const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const app = express();
// Render (and most PaaS hosts) terminate TLS at a reverse proxy in front of the app.
app.set("trust proxy", 1);
const PORT = process.env.PORT || 3000;

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const PUBLIC_DIR = path.join(__dirname, "public");
const ADMIN_DIR = path.join(__dirname, "admin");

const { cities, bySlug: cityBySlug, regions } = require("./lib/cities");
const { renderCityPage, renderCitiesHub } = require("./lib/city-pages");

// Public base URL used for canonical links, sitemap and structured data.
const SITE_URL = (process.env.SITE_URL || "https://kitchenpro-store.onrender.com").replace(/\/+$/, "");

// Data files
const PRODUCTS_FILE = path.join(DATA_DIR, "products.json");
const ORDERS_FILE = path.join(DATA_DIR, "orders.json");
const MESSAGES_FILE = path.join(DATA_DIR, "messages.json");
const SUBSCRIBERS_FILE = path.join(DATA_DIR, "subscribers.json");

const CATEGORIES = ["cookware", "appliances", "knives", "utensils", "bakeware", "storage"];
const ORDER_STATUSES = ["pending", "confirmed", "shipped", "delivered"];
const GST_RATE = 0.18;
const DEFAULT_PRODUCT_IMAGE = "\uD83C\uDF73"; // 🍳

// Admin credentials (override with environment variables in production)
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || "admin";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "kitchenpro123";
const ADMIN_PASSWORD_SALT = "kitchenpro-admin-salt";
const ADMIN_PASSWORD_HASH = crypto.scryptSync(ADMIN_PASSWORD, ADMIN_PASSWORD_SALT, 32);

const SESSION_COOKIE = "admin_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours
const sessions = new Map(); // token -> expiresAt
const loginAttempts = new Map(); // ip -> { count, resetAt }
const MAX_LOGIN_ATTEMPTS = 10;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;

// ---------------------------------------------------------------------------
// Data helpers
// ---------------------------------------------------------------------------
function ensureDataFiles() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  for (const file of [PRODUCTS_FILE, ORDERS_FILE, MESSAGES_FILE, SUBSCRIBERS_FILE]) {
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, "[]");
    }
  }
}

function readJson(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

// Atomic write: write to a temp file then rename so a crash never leaves a half-written file
function writeJson(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

function nextId(items) {
  return items.length > 0 ? Math.max(...items.map((i) => Number(i.id) || 0)) + 1 : 1;
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------
const isString = (v) => typeof v === "string";
const isNonEmptyString = (v, max = 200) => isString(v) && v.trim().length > 0 && v.length <= max;
const isNumber = (v) => typeof v === "number" && Number.isFinite(v);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validateProduct(body) {
  const errors = [];
  const b = body && typeof body === "object" ? body : {};

  if (!isNonEmptyString(b.name, 200)) errors.push("name is required (max 200 chars)");
  if (!CATEGORIES.includes(b.category)) {
    errors.push(`category must be one of: ${CATEGORIES.join(", ")}`);
  }
  if (!isNumber(b.price) || b.price <= 0) errors.push("price must be a positive number");

  let oldPrice = null;
  if (b.oldPrice !== undefined && b.oldPrice !== null && b.oldPrice !== "") {
    if (!isNumber(b.oldPrice) || b.oldPrice <= 0) {
      errors.push("oldPrice must be a positive number or null");
    } else if (isNumber(b.price) && b.oldPrice <= b.price) {
      errors.push("oldPrice must be greater than price");
    } else {
      oldPrice = b.oldPrice;
    }
  }

  if (!isNonEmptyString(b.description, 5000)) errors.push("description is required");

  let stock = 100;
  if (b.stock !== undefined && b.stock !== null && b.stock !== "") {
    if (!Number.isInteger(b.stock) || b.stock < 0) {
      errors.push("stock must be a non-negative integer");
    } else {
      stock = b.stock;
    }
  }

  let image = DEFAULT_PRODUCT_IMAGE;
  if (b.image !== undefined && b.image !== null && b.image !== "") {
    if (!isNonEmptyString(b.image, 300)) errors.push("image must be a short string");
    else image = b.image.trim();
  }

  let features = [];
  if (b.features !== undefined && b.features !== null) {
    if (!Array.isArray(b.features) || !b.features.every((f) => isNonEmptyString(f, 200))) {
      errors.push("features must be an array of strings");
    } else {
      features = b.features.map((f) => f.trim());
    }
  }

  let specifications = {};
  if (b.specifications !== undefined && b.specifications !== null) {
    const valid =
      typeof b.specifications === "object" &&
      !Array.isArray(b.specifications) &&
      Object.entries(b.specifications).every(([k, v]) => isNonEmptyString(k, 100) && isNonEmptyString(v, 200));
    if (!valid) errors.push("specifications must be an object of string values");
    else {
      specifications = {};
      for (const [k, v] of Object.entries(b.specifications)) specifications[k.trim()] = v.trim();
    }
  }

  const data = {
    name: isString(b.name) ? b.name.trim() : "",
    category: b.category,
    price: b.price,
    oldPrice,
    description: isString(b.description) ? b.description.trim() : "",
    image,
    stock,
    features,
    specifications,
  };

  return { errors, data };
}

function validateOrder(body, products) {
  const errors = [];
  const b = body && typeof body === "object" ? body : {};

  // Customer
  const c = b.customer && typeof b.customer === "object" ? b.customer : {};
  const customer = {
    name: isString(c.name) ? c.name.trim() : "",
    email: isString(c.email) ? c.email.trim() : "",
    phone: isString(c.phone) ? c.phone.trim() : "",
    address: isString(c.address) ? c.address.trim() : "",
    city: isString(c.city) ? c.city.trim() : "",
    pincode: isString(c.pincode) ? c.pincode.trim() : "",
  };
  if (!isNonEmptyString(customer.name, 120)) errors.push("customer.name is required");
  if (!EMAIL_RE.test(customer.email) || customer.email.length > 200) errors.push("customer.email is invalid");
  if (!/^[+\d][\d\s-]{7,18}$/.test(customer.phone)) errors.push("customer.phone is invalid");
  if (!isNonEmptyString(customer.address, 500)) errors.push("customer.address is required");
  if (!isNonEmptyString(customer.city, 100)) errors.push("customer.city is required");
  if (!/^\d{4,10}$/.test(customer.pincode)) errors.push("customer.pincode is invalid");

  // Items: prices always come from the server-side catalogue
  if (!Array.isArray(b.items) || b.items.length === 0) {
    errors.push("items must be a non-empty array");
  }

  const items = [];
  if (Array.isArray(b.items)) {
    const productById = new Map(products.map((p) => [p.id, p]));
    for (const raw of b.items) {
      const id = raw && Number(raw.id);
      const quantity = raw && Number(raw.quantity);
      if (!Number.isInteger(id) || id <= 0) {
        errors.push("each item needs a valid product id");
        continue;
      }
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
        errors.push("each item quantity must be an integer between 1 and 99");
        continue;
      }
      const product = productById.get(id);
      if (!product) {
        errors.push(`product ${id} not found`);
        continue;
      }
      const existing = items.find((i) => i.id === id);
      if (existing) {
        existing.quantity += quantity;
      } else {
        items.push({
          id: product.id,
          name: product.name,
          price: product.price,
          oldPrice: product.oldPrice || null,
          image: product.image || DEFAULT_PRODUCT_IMAGE,
          quantity,
        });
      }
    }
  }

  // Stock check on aggregated quantities
  for (const item of items) {
    const product = products.find((p) => p.id === item.id);
    if (item.quantity > (Number(product.stock) || 0)) {
      errors.push(`insufficient stock for "${product.name}" (in stock: ${product.stock || 0})`);
    }
  }

  let subtotal = 0;
  let discount = 0;
  for (const item of items) {
    subtotal += item.price * item.quantity;
    if (item.oldPrice && item.oldPrice > item.price) {
      discount += (item.oldPrice - item.price) * item.quantity;
    }
  }
  const tax = Math.round(subtotal * GST_RATE);
  const total = subtotal + tax;

  return { errors, data: { items, customer, subtotal, discount, tax, total } };
}

// ---------------------------------------------------------------------------
// Admin session helpers
// ---------------------------------------------------------------------------
function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function getSession(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const expiresAt = sessions.get(token);
  if (!expiresAt || expiresAt < Date.now()) {
    sessions.delete(token);
    return null;
  }
  return token;
}

function requireAdmin(req, res, next) {
  if (!getSession(req)) {
    return res.status(401).json({ success: false, message: "Unauthorized. Please log in." });
  }
  next();
}

function pruneExpiredSessions() {
  const now = Date.now();
  for (const [token, expiresAt] of sessions) {
    if (expiresAt < now) sessions.delete(token);
  }
}

function safeComparePassword(password) {
  const hash = crypto.scryptSync(String(password), ADMIN_PASSWORD_SALT, 32);
  return crypto.timingSafeEqual(hash, ADMIN_PASSWORD_HASH);
}

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  next();
});

app.use(express.json({ limit: "100kb" }));
app.use(express.static(PUBLIC_DIR));

// ---------------------------------------------------------------------------
// Public API: products
// ---------------------------------------------------------------------------
app.get("/api/products", (req, res) => {
  res.json({ success: true, products: readJson(PRODUCTS_FILE) });
});

app.get("/api/products/:id", (req, res) => {
  const id = parseInt(req.params.id, 10);
  const product = readJson(PRODUCTS_FILE).find((p) => p.id === id);
  if (!product) {
    return res.status(404).json({ success: false, message: "Product not found" });
  }
  res.json({ success: true, product });
});

// ---------------------------------------------------------------------------
// Public API: orders
// ---------------------------------------------------------------------------
app.post("/api/orders", (req, res) => {
  const products = readJson(PRODUCTS_FILE);
  const { errors, data } = validateOrder(req.body, products);
  if (errors.length > 0) {
    return res.status(400).json({ success: false, message: "Invalid order", errors });
  }

  const orders = readJson(ORDERS_FILE);
  const newOrder = {
    id: nextId(orders),
    items: data.items,
    customer: data.customer,
    subtotal: data.subtotal,
    discount: data.discount,
    tax: data.tax,
    total: data.total,
    status: "pending",
    createdAt: new Date().toISOString(),
  };

  // Decrement stock
  for (const item of data.items) {
    const product = products.find((p) => p.id === item.id);
    product.stock = (Number(product.stock) || 0) - item.quantity;
  }
  writeJson(PRODUCTS_FILE, products);

  orders.push(newOrder);
  writeJson(ORDERS_FILE, orders);

  res.json({ success: true, order: newOrder });
});

// ---------------------------------------------------------------------------
// Public API: contact + newsletter
// ---------------------------------------------------------------------------
app.post("/api/contact", (req, res) => {
  const b = req.body && typeof req.body === "object" ? req.body : {};
  const errors = [];
  const name = isString(b.name) ? b.name.trim() : "";
  const email = isString(b.email) ? b.email.trim() : "";
  const phone = isString(b.phone) ? b.phone.trim() : "";
  const subject = isString(b.subject) ? b.subject.trim() : "";
  const message = isString(b.message) ? b.message.trim() : "";

  if (!isNonEmptyString(name, 120)) errors.push("name is required");
  if (!EMAIL_RE.test(email) || email.length > 200) errors.push("email is invalid");
  if (phone && !/^[+\d][\d\s-]{7,18}$/.test(phone)) errors.push("phone is invalid");
  if (!isNonEmptyString(subject, 200)) errors.push("subject is required");
  if (!isNonEmptyString(message, 5000)) errors.push("message is required");

  if (errors.length > 0) {
    return res.status(400).json({ success: false, message: "Invalid message", errors });
  }

  const messages = readJson(MESSAGES_FILE);
  messages.push({ id: nextId(messages), name, email, phone, subject, message, createdAt: new Date().toISOString() });
  writeJson(MESSAGES_FILE, messages);

  // Don't expose the internal message id to the public
  res.json({ success: true });
});

app.post("/api/newsletter", (req, res) => {
  const b = req.body && typeof req.body === "object" ? req.body : {};
  const email = isString(b.email) ? b.email.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email) || email.length > 200) {
    return res.status(400).json({ success: false, message: "Please enter a valid email address" });
  }
  const subscribers = readJson(SUBSCRIBERS_FILE);
  if (!subscribers.some((s) => s.email === email)) {
    subscribers.push({ id: nextId(subscribers), email, createdAt: new Date().toISOString() });
    writeJson(SUBSCRIBERS_FILE, subscribers);
  }
  res.json({ success: true });
});

// ---------------------------------------------------------------------------
// Admin auth API
// ---------------------------------------------------------------------------
app.post("/api/admin/login", (req, res) => {
  const ip = req.ip || "unknown";
  const now = Date.now();
  const attempt = loginAttempts.get(ip);
  if (attempt && attempt.resetAt > now && attempt.count >= MAX_LOGIN_ATTEMPTS) {
    return res.status(429).json({ success: false, message: "Too many login attempts. Please try again later." });
  }

  const b = req.body && typeof req.body === "object" ? req.body : {};
  const username = isString(b.username) ? b.username : "";
  const password = isString(b.password) ? b.password : "";

  const userOk = username.length > 0 && username === ADMIN_USERNAME;
  const passOk = password.length > 0 && safeComparePassword(password);

  if (!userOk || !passOk) {
    const current = loginAttempts.get(ip);
    if (!current || current.resetAt <= now) {
      loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
    } else {
      current.count += 1;
    }
    return res.status(401).json({ success: false, message: "Invalid username or password" });
  }

  loginAttempts.delete(ip);
  pruneExpiredSessions();
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, now + SESSION_TTL_MS);
  const cookieSecurity = req.secure ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/${cookieSecurity}; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  );
  res.json({ success: true, username });
});

app.post("/api/admin/logout", (req, res) => {
  const token = getSession(req);
  if (token) sessions.delete(token);
  const cookieSecurity = req.secure ? "; Secure" : "";
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; HttpOnly; SameSite=Strict; Path=/${cookieSecurity}; Max-Age=0`);
  res.json({ success: true });
});

app.get("/api/admin/me", (req, res) => {
  if (!getSession(req)) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }
  res.json({ success: true, username: ADMIN_USERNAME });
});

// ---------------------------------------------------------------------------
// Admin API: products
// ---------------------------------------------------------------------------
app.post("/api/admin/products", requireAdmin, (req, res) => {
  const { errors, data } = validateProduct(req.body);
  if (errors.length > 0) {
    return res.status(400).json({ success: false, message: "Invalid product", errors });
  }
  const products = readJson(PRODUCTS_FILE);
  const newProduct = { id: nextId(products), ...data, createdAt: new Date().toISOString() };
  products.push(newProduct);
  writeJson(PRODUCTS_FILE, products);
  res.json({ success: true, product: newProduct });
});

app.put("/api/admin/products/:id", requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const products = readJson(PRODUCTS_FILE);
  const index = products.findIndex((p) => p.id === id);
  if (index === -1) {
    return res.status(404).json({ success: false, message: "Product not found" });
  }

  const existing = products[index];
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const merged = {
    ...existing,
    ...body,
    id: existing.id,
    createdAt: existing.createdAt,
  };
  const { errors, data } = validateProduct(merged);
  if (errors.length > 0) {
    return res.status(400).json({ success: false, message: "Invalid product", errors });
  }

  products[index] = { ...existing, ...data };
  writeJson(PRODUCTS_FILE, products);
  res.json({ success: true, product: products[index] });
});

app.delete("/api/admin/products/:id", requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  let products = readJson(PRODUCTS_FILE);
  const exists = products.some((p) => p.id === id);
  if (!exists) {
    return res.status(404).json({ success: false, message: "Product not found" });
  }
  products = products.filter((p) => p.id !== id);
  writeJson(PRODUCTS_FILE, products);
  res.json({ success: true });
});

// ---------------------------------------------------------------------------
// Admin API: orders
// ---------------------------------------------------------------------------
app.get("/api/admin/orders", requireAdmin, (req, res) => {
  res.json({ success: true, orders: readJson(ORDERS_FILE) });
});

app.put("/api/admin/orders/:id", requireAdmin, (req, res) => {
  const id = parseInt(req.params.id, 10);
  const orders = readJson(ORDERS_FILE);
  const order = orders.find((o) => o.id === id);
  if (!order) {
    return res.status(404).json({ success: false, message: "Order not found" });
  }
  const status = req.body && req.body.status;
  if (!ORDER_STATUSES.includes(status)) {
    return res.status(400).json({ success: false, message: `status must be one of: ${ORDER_STATUSES.join(", ")}` });
  }
  order.status = status;
  writeJson(ORDERS_FILE, orders);
  res.json({ success: true, order });
});

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------
app.get("/", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "index.html")));
app.get("/products", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "products.html")));
app.get("/product/:id", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "product.html")));
app.get("/cart", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "cart.html")));
app.get("/checkout", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "checkout.html")));
app.get("/about", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "about.html")));
app.get("/contact", (req, res) => res.sendFile(path.join(PUBLIC_DIR, "contact.html")));
app.get("/admin", (req, res) => res.sendFile(path.join(ADMIN_DIR, "admin.html")));

// City guides: server-rendered for SEO, with unique hand-written local content.
app.get("/cities", (req, res) => {
  res.type("html").send(renderCitiesHub({ cities, bySlug: cityBySlug, regions, siteUrl: SITE_URL }));
});

app.get("/cities/:slug", (req, res, next) => {
  const city = cityBySlug.get(String(req.params.slug || "").toLowerCase());
  if (!city) return next();
  const products = readJson(PRODUCTS_FILE);
  res.type("html").send(
    renderCityPage(city, { cities, bySlug: cityBySlug, regions, products, siteUrl: SITE_URL })
  );
});

app.get("/sitemap.xml", (req, res) => {
  const lastmod = new Date().toISOString().slice(0, 10);
  const urls = [
    { loc: `${SITE_URL}/`, changefreq: "daily", priority: "1.0" },
    { loc: `${SITE_URL}/products`, changefreq: "daily", priority: "0.9" },
    ...readJson(PRODUCTS_FILE).map((p) => ({
      loc: `${SITE_URL}/product/${encodeURIComponent(p.id)}`,
      changefreq: "weekly",
      priority: "0.7",
    })),
    { loc: `${SITE_URL}/cities`, changefreq: "weekly", priority: "0.9" },
    ...cities.map((c) => ({
      loc: `${SITE_URL}/cities/${c.slug}`,
      changefreq: "weekly",
      priority: "0.8",
    })),
    { loc: `${SITE_URL}/about`, changefreq: "monthly", priority: "0.5" },
    { loc: `${SITE_URL}/contact`, changefreq: "monthly", priority: "0.5" },
  ];
  const escapeXml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const body = urls
    .map(
      (u) =>
        `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${lastmod}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
    )
    .join("\n");
  res
    .type("application/xml")
    .send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`);
});

// ---------------------------------------------------------------------------
// 404 + error handlers
// ---------------------------------------------------------------------------
app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ success: false, message: "Not found" });
  }
  res.status(404).sendFile(path.join(PUBLIC_DIR, "404.html"));
});

// Never leak stack traces or internal paths to clients
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);

  const isApi = req.path.startsWith("/api/");
  if (err.type === "entity.parse.failed" || err instanceof SyntaxError) {
    const message = "Invalid JSON body";
    return isApi
      ? res.status(400).json({ success: false, message })
      : res.status(400).type("text/plain").send(message);
  }
  if (err.type === "entity.too.large") {
    const message = "Request body too large";
    return isApi
      ? res.status(413).json({ success: false, message })
      : res.status(413).type("text/plain").send(message);
  }

  console.error("Unhandled error:", err);
  const message = "Something went wrong. Please try again later.";
  return isApi
    ? res.status(500).json({ success: false, message })
    : res.status(500).type("text/plain").send(message);
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------
ensureDataFiles();

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Kitchen Store running at http://localhost:${PORT}`);
    console.log(`Admin dashboard: http://localhost:${PORT}/admin`);
    if (!process.env.ADMIN_PASSWORD) {
      console.log("Using default admin credentials (admin / kitchenpro123). Set ADMIN_USERNAME and ADMIN_PASSWORD env vars to change them.");
    }
  });
}

module.exports = app;
