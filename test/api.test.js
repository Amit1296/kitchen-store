const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { cities } = require("../lib/cities");

// Run the app against a temporary copy of the data directory
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "kitchen-store-test-"));
const srcData = path.join(__dirname, "..", "data");
for (const file of ["products.json", "orders.json"]) {
  fs.copyFileSync(path.join(srcData, file), path.join(tmpDir, file));
}
process.env.DATA_DIR = tmpDir;
process.env.ADMIN_USERNAME = "admin";
process.env.ADMIN_PASSWORD = "test-password";

const app = require("../server");

let server;
let baseUrl;
let adminCookie = "";

before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

async function request(pathname, options = {}) {
  const res = await fetch(baseUrl + pathname, options);
  const text = await res.text();
  let body = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, body, headers: res.headers, text };
}

function jsonOptions(method, body, cookie) {
  const headers = { "Content-Type": "application/json" };
  if (cookie) headers.Cookie = cookie;
  return { method, headers, body: JSON.stringify(body) };
}

const validCustomer = {
  name: "Test User",
  email: "test@example.com",
  phone: "9876543210",
  address: "123 Test Street",
  city: "Delhi",
  pincode: "110001",
};

async function login() {
  const res = await request("/api/admin/login", jsonOptions("POST", { username: "admin", password: "test-password" }));
  assert.equal(res.status, 200);
  const cookie = res.headers.get("set-cookie");
  assert.ok(cookie && cookie.includes("admin_session="));
  adminCookie = cookie.split(";")[0];
}

// ---------------------------------------------------------------------------
// Pages and static assets
// ---------------------------------------------------------------------------
test("store pages return 200", async () => {
  for (const page of ["/", "/products", "/product/1", "/cart", "/checkout", "/about", "/contact", "/admin"]) {
    const res = await request(page);
    assert.equal(res.status, 200, `${page} should be 200`);
  }
});

test("unknown page returns custom 404 page and unknown API returns JSON 404", async () => {
  const page = await request("/does-not-exist");
  assert.equal(page.status, 404);
  assert.match(page.text, /Page Not Found/);

  const api = await request("/api/does-not-exist");
  assert.equal(api.status, 404);
  assert.equal(api.body.success, false);
});

// ---------------------------------------------------------------------------
// City guide pages, sitemap and robots.txt
// ---------------------------------------------------------------------------
test("city guide hub lists every city and links to each guide", async () => {
  const res = await request("/cities");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /text\/html/);
  assert.ok(res.text.includes('rel="canonical" href="https://kitchenpro-store.onrender.com/cities"'));
  assert.ok(cities.length >= 30, "expected at least 30 city guides");
  for (const city of cities) {
    assert.ok(res.text.includes(`href="/cities/${city.slug}"`), `/cities should link to ${city.slug}`);
    assert.ok(res.text.includes(`<h3>${city.name}</h3>`), `/cities should show ${city.name}`);
  }
  assert.ok(res.text.includes('"@type":"CollectionPage"'));
  assert.ok(res.text.includes('"@type":"FAQPage"'));

  // Store pages should link to the city guides for discovery and crawling.
  const home = await request("/");
  assert.ok(home.text.includes('href="/cities"'), "home page should link to /cities");
});

test("every city guide returns unique, informative HTML with structured data", async () => {
  const seenTitles = new Set();
  const seenDescriptions = new Set();
  const seenBlocks = new Set();

  for (const city of cities) {
    const res = await request(`/cities/${city.slug}`);
    assert.equal(res.status, 200, `${city.slug} should be 200`);
    assert.match(res.headers.get("content-type"), /text\/html/);
    const html = res.text;

    const title = (html.match(/<title>([^<]+)<\/title>/) || [])[1];
    const description = (html.match(/<meta name="description" content="([^"]+)"/) || [])[1];
    assert.ok(title && title.includes(city.name), `${city.slug} needs a title with its city name`);
    assert.ok(description && description.length >= 80, `${city.slug} needs a descriptive meta description`);
    assert.ok(!seenTitles.has(title), `duplicate title for ${city.slug}`);
    assert.ok(!seenDescriptions.has(description), `duplicate meta description for ${city.slug}`);
    seenTitles.add(title);
    seenDescriptions.add(description);

    assert.ok(
      html.includes(`<h1>Kitchen Equipment in ${city.name}</h1>`),
      `${city.slug} should have a city-specific H1`
    );
    assert.ok(html.includes(`rel="canonical" href="https://kitchenpro-store.onrender.com/cities/${city.slug}"`));
    assert.ok(html.includes('"@type":"FAQPage"'), `${city.slug} should include FAQ structured data`);
    assert.ok(html.includes('"@type":"BreadcrumbList"'), `${city.slug} should include breadcrumb structured data`);
    assert.ok(html.includes('"@type":"WebPage"'), `${city.slug} should include WebPage structured data`);

    // Areas and product recommendations render from the city data and live catalogue.
    assert.ok(html.includes(city.areas[0]), `${city.slug} should list local areas`);
    for (const [productId] of city.favorites) {
      assert.ok(html.includes(`href="/product/${productId}"`), `${city.slug} should link to product ${productId}`);
    }
    assert.ok(html.includes('href="/cities"'), `${city.slug} should link back to the city hub`);
    for (const nearby of city.nearby) {
      assert.ok(html.includes(`href="/cities/${nearby}"`), `${city.slug} should link to nearby city ${nearby}`);
    }

    // Unique editorial blocks across cities (teasers, tips, FAQ answers, product reasons).
    const blocks = [
      city.teaser,
      ...city.tips.map(([, text]) => text),
      ...city.faqs.map(([, answer]) => answer),
      ...city.favorites.map(([, reason]) => reason),
    ];
    for (const block of blocks) {
      const key = block.toLowerCase().replace(/\s+/g, " ").trim();
      assert.ok(!seenBlocks.has(key), `duplicate editorial block in ${city.slug}: ${block.slice(0, 60)}`);
      seenBlocks.add(key);
    }

    // Word count (visible text without scripts/markup): pages should be genuinely informative.
    const visible = html
      .replace(/<script[\s\S]*?<\/script>/g, " ")
      .replace(/<style[\s\S]*?<\/style>/g, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&[a-z#0-9]+;/gi, " ");
    const words = visible.split(/\s+/).filter(Boolean).length;
    assert.ok(words >= 600, `${city.slug} should have at least 600 words, got ${words}`);
  }
  assert.ok(seenTitles.size === cities.length);
  assert.ok(seenDescriptions.size === cities.length);
});

test("unknown city guide returns the custom 404 page", async () => {
  const res = await request("/cities/atlantis");
  assert.equal(res.status, 404);
  assert.match(res.text, /Page Not Found/);
});

test("sitemap.xml lists store pages and every city guide; robots.txt points to it", async () => {
  const res = await request("/sitemap.xml");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /xml/);
  assert.ok(res.text.includes("<loc>https://kitchenpro-store.onrender.com/</loc>"));
  assert.ok(res.text.includes("<loc>https://kitchenpro-store.onrender.com/cities</loc>"));
  assert.ok(res.text.includes("<loc>https://kitchenpro-store.onrender.com/product/1</loc>"));
  for (const city of cities) {
    assert.ok(
      res.text.includes(`<loc>https://kitchenpro-store.onrender.com/cities/${city.slug}</loc>`),
      `sitemap should include ${city.slug}`
    );
  }

  const robots = await request("/robots.txt");
  assert.equal(robots.status, 200);
  assert.ok(robots.text.includes("Sitemap: https://kitchenpro-store.onrender.com/sitemap.xml"));
  assert.ok(robots.text.includes("Disallow: /admin"));
});

// ---------------------------------------------------------------------------
// Public product API
// ---------------------------------------------------------------------------
test("GET /api/products lists products and /api/products/:id handles missing ids", async () => {
  const list = await request("/api/products");
  assert.equal(list.status, 200);
  assert.equal(list.body.success, true);
  assert.ok(Array.isArray(list.body.products));
  assert.ok(list.body.products.length >= 8);

  const one = await request("/api/products/1");
  assert.equal(one.status, 200);
  assert.equal(one.body.product.id, 1);

  const missing = await request("/api/products/9999");
  assert.equal(missing.status, 404);
  assert.equal(missing.body.success, false);
});

// ---------------------------------------------------------------------------
// Admin authentication
// ---------------------------------------------------------------------------
test("admin API rejects unauthenticated requests", async () => {
  assert.equal((await request("/api/admin/me")).status, 401);
  assert.equal((await request("/api/admin/orders")).status, 401);
  assert.equal((await request("/api/admin/products", jsonOptions("POST", { name: "x" }))).status, 401);
  assert.equal((await request("/api/admin/products/1", { method: "DELETE" })).status, 401);
  assert.equal((await request("/api/admin/orders/1", jsonOptions("PUT", { status: "shipped" }))).status, 401);
});

test("admin login fails with wrong credentials and succeeds with correct ones", async () => {
  const bad = await request("/api/admin/login", jsonOptions("POST", { username: "admin", password: "wrong" }));
  assert.equal(bad.status, 401);
  assert.equal(bad.body.success, false);

  await login();

  const me = await request("/api/admin/me", { headers: { Cookie: adminCookie } });
  assert.equal(me.status, 200);
  assert.equal(me.body.username, "admin");
});

// ---------------------------------------------------------------------------
// Orders: validation + server-side totals + stock
// ---------------------------------------------------------------------------
test("invalid orders are rejected", async () => {
  const empty = await request("/api/orders", jsonOptions("POST", {}));
  assert.equal(empty.status, 400);
  assert.ok(Array.isArray(empty.body.errors) && empty.body.errors.length > 0);

  const badItems = await request("/api/orders", jsonOptions("POST", {
    items: [{ id: 9999, quantity: 1 }],
    customer: validCustomer,
  }));
  assert.equal(badItems.status, 400);

  const tooMany = await request("/api/orders", jsonOptions("POST", {
    items: [{ id: 1, quantity: 999 }],
    customer: validCustomer,
  }));
  assert.equal(tooMany.status, 400);

  const badCustomer = await request("/api/orders", jsonOptions("POST", {
    items: [{ id: 1, quantity: 1 }],
    customer: { name: "", email: "nope", phone: "x", address: "", city: "", pincode: "abc" },
  }));
  assert.equal(badCustomer.status, 400);
});

test("orders use server-side prices, add GST, ignore client prices and decrement stock", async () => {
  const before = await request("/api/products/1");
  const stockBefore = before.body.product.stock;

  const res = await request("/api/orders", jsonOptions("POST", {
    items: [{ id: 1, quantity: 2, price: 1, name: "Hacked", oldPrice: 999999 }],
    total: 1,
    subtotal: 1,
    customer: validCustomer,
  }));
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);

  const order = res.body.order;
  // Product 1: price 2499, oldPrice 3999
  assert.equal(order.subtotal, 2499 * 2);
  assert.equal(order.tax, Math.round(2499 * 2 * 0.18));
  assert.equal(order.total, 2499 * 2 + Math.round(2499 * 2 * 0.18));
  assert.equal(order.items[0].price, 2499);
  assert.equal(order.items[0].name, before.body.product.name);
  assert.equal(order.status, "pending");

  const after = await request("/api/products/1");
  assert.equal(after.body.product.stock, stockBefore - 2);
});

test("orders exceeding stock are rejected", async () => {
  const product = (await request("/api/products/2")).body.product;
  const res = await request("/api/orders", jsonOptions("POST", {
    items: [{ id: 2, quantity: product.stock + 1 }],
    customer: validCustomer,
  }));
  assert.equal(res.status, 400);
});

// ---------------------------------------------------------------------------
// Admin products
// ---------------------------------------------------------------------------
test("admin product creation validates input", async () => {
  const bad = await request("/api/admin/products", jsonOptions("POST", {
    name: "",
    category: "not-a-category",
    price: -5,
    description: "",
  }, adminCookie));
  assert.equal(bad.status, 400);
  assert.ok(bad.body.errors.length >= 3);

  const badOldPrice = await request("/api/admin/products", jsonOptions("POST", {
    name: "Test Pan",
    category: "cookware",
    price: 500,
    oldPrice: 400,
    description: "A test product",
  }, adminCookie));
  assert.equal(badOldPrice.status, 400);
});

test("admin can create, update and delete a product", async () => {
  const created = await request("/api/admin/products", jsonOptions("POST", {
    name: "Test Pan",
    category: "cookware",
    price: 500,
    oldPrice: 700,
    description: "A test product",
    stock: 5,
    features: ["Feature one"],
    specifications: { Material: "Steel" },
  }, adminCookie));
  assert.equal(created.status, 200);
  const product = created.body.product;
  assert.equal(product.image, "\uD83C\uDF73"); // default emoji, not a broken URL
  assert.deepEqual(product.features, ["Feature one"]);
  assert.deepEqual(product.specifications, { Material: "Steel" });

  const updated = await request(`/api/admin/products/${product.id}`, jsonOptions("PUT", {
    name: "Test Pan Updated",
    price: 450,
  }, adminCookie));
  assert.equal(updated.status, 200);
  assert.equal(updated.body.product.name, "Test Pan Updated");
  assert.equal(updated.body.product.price, 450);
  assert.equal(updated.body.product.features.length, 1); // preserved

  const deleted = await request(`/api/admin/products/${product.id}`, { method: "DELETE", headers: { Cookie: adminCookie } });
  assert.equal(deleted.status, 200);

  const again = await request(`/api/admin/products/${product.id}`, { method: "DELETE", headers: { Cookie: adminCookie } });
  assert.equal(again.status, 404);
});

// ---------------------------------------------------------------------------
// Admin orders
// ---------------------------------------------------------------------------
test("admin can list orders and update order status with validation", async () => {
  const list = await request("/api/admin/orders", { headers: { Cookie: adminCookie } });
  assert.equal(list.status, 200);
  assert.ok(list.body.orders.length >= 1);
  const orderId = list.body.orders[0].id;

  const bad = await request(`/api/admin/orders/${orderId}`, jsonOptions("PUT", { status: "bogus" }, adminCookie));
  assert.equal(bad.status, 400);

  const ok = await request(`/api/admin/orders/${orderId}`, jsonOptions("PUT", { status: "shipped" }, adminCookie));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.order.status, "shipped");
});

// ---------------------------------------------------------------------------
// Error handling
// ---------------------------------------------------------------------------
test("malformed JSON returns clean JSON error without stack trace", async () => {
  const res = await fetch(baseUrl + "/api/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{bad json",
  });
  assert.equal(res.status, 400);
  const text = await res.text();
  assert.match(text, /Invalid JSON body/);
  assert.ok(!text.includes("node_modules"));
  assert.ok(!text.includes("SyntaxError"));
  const body = JSON.parse(text);
  assert.equal(body.success, false);
});

// ---------------------------------------------------------------------------
// Contact + newsletter
// ---------------------------------------------------------------------------
test("contact form validates and stores messages", async () => {
  const bad = await request("/api/contact", jsonOptions("POST", { name: "A", email: "bad", subject: "Hi", message: "Hello" }));
  assert.equal(bad.status, 400);

  const ok = await request("/api/contact", jsonOptions("POST", {
    name: "A User",
    email: "user@example.com",
    phone: "9876543210",
    subject: "Hello",
    message: "I have a question",
  }));
  assert.equal(ok.status, 200);
  assert.equal(ok.body.success, true);

  const messages = JSON.parse(fs.readFileSync(path.join(tmpDir, "messages.json"), "utf8"));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].email, "user@example.com");
});

test("newsletter validates and de-duplicates emails", async () => {
  const bad = await request("/api/newsletter", jsonOptions("POST", { email: "not-an-email" }));
  assert.equal(bad.status, 400);

  const ok = await request("/api/newsletter", jsonOptions("POST", { email: "Sub@Example.com" }));
  assert.equal(ok.status, 200);

  const dup = await request("/api/newsletter", jsonOptions("POST", { email: "sub@example.com" }));
  assert.equal(dup.status, 200);

  const subscribers = JSON.parse(fs.readFileSync(path.join(tmpDir, "subscribers.json"), "utf8"));
  assert.equal(subscribers.length, 1);
  assert.equal(subscribers[0].email, "sub@example.com");
});
