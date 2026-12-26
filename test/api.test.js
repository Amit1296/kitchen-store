const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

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
