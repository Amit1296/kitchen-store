// Shared HTML shell for the server-rendered city guide pages.

const POPULAR_CITY_SLUGS = [
  "delhi", "mumbai", "bengaluru", "hyderabad", "chennai", "kolkata",
  "pune", "ahmedabad", "jaipur", "lucknow", "surat", "kochi",
];

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// JSON for inline <script type="application/ld+json"> blocks: never let data close the tag.
function jsonForScript(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function renderHeader() {
  return `  <header class="header">
    <nav class="nav container">
      <a href="/" class="logo">Kitchen<span>Pro</span></a>
      <form class="search-bar" action="/products" method="get" role="search">
        <input type="text" name="search" placeholder="Search for Products, Brands and More" aria-label="Search products">
        <button type="submit" class="search-btn" aria-label="Search">&#128269;</button>
      </form>
      <div class="nav-actions">
        <a href="/cities" class="city-guide-link">City Guides</a>
        <a href="/cart" class="cart-link">&#128722; Cart <span class="cart-count" id="cartCount">0</span></a>
      </div>
      <button class="menu-toggle" type="button" onclick="toggleMenu()" aria-label="Menu">
        <span></span><span></span><span></span>
      </button>
    </nav>
  </header>`;
}

function renderCategoryNav() {
  return `  <nav class="category-nav" aria-label="Product categories">
    <div class="container">
      <a href="/products?category=cookware">Cookware</a>
      <a href="/products?category=appliances">Appliances</a>
      <a href="/products?category=knives">Knives</a>
      <a href="/products?category=utensils">Utensils</a>
      <a href="/products?category=bakeware">Bakeware</a>
      <a href="/products?category=storage">Storage</a>
      <a href="/products">All Products</a>
      <a href="/cities">City Guides</a>
      <a href="/about">About Us</a>
      <a href="/contact">Contact</a>
    </div>
  </nav>`;
}

function renderBreadcrumb(items) {
  const crumbs = items
    .map((item, i) => {
      const isLast = i === items.length - 1;
      const label = escapeHtml(item.name);
      const inner = isLast
        ? `<span aria-current="page">${label}</span>`
        : `<a href="${escapeHtml(item.href)}">${label}</a>`;
      return `<li>${inner}</li>`;
    })
    .join('<li class="breadcrumb-sep" aria-hidden="true">&#8250;</li>');
  return `  <nav class="breadcrumb" aria-label="Breadcrumb">
    <div class="container">
      <ol>${crumbs}</ol>
    </div>
  </nav>`;
}

function renderFooter({ bySlug }) {
  const popular = POPULAR_CITY_SLUGS
    .map((slug) => bySlug.get(slug))
    .filter(Boolean)
    .map((city) => `<a href="/cities/${city.slug}">${escapeHtml(city.name)}</a>`)
    .join("");
  return `  <footer class="footer">
    <div class="footer-top">
      <div class="container">
        <div class="footer-brand">
          <a href="/" class="logo">Kitchen<span>Pro</span></a>
          <p>Your one-stop shop for premium kitchen equipment and cookware. We bring you the best products from top brands at competitive prices, delivered across India.</p>
        </div>
        <div>
          <h3>About</h3>
          <ul>
            <li><a href="/contact">Contact Us</a></li>
            <li><a href="/about">About Us</a></li>
            <li><a href="/products">Shop All</a></li>
            <li><a href="/cities">Cities We Serve</a></li>
          </ul>
        </div>
        <div>
          <h3>Help</h3>
          <ul>
            <li><a href="/contact">Payments</a></li>
            <li><a href="/contact">Shipping</a></li>
            <li><a href="/contact">Cancellation &amp; Returns</a></li>
            <li><a href="/contact">FAQ</a></li>
          </ul>
        </div>
        <div>
          <h3>Policy</h3>
          <ul>
            <li><a href="/about">Return Policy</a></li>
            <li><a href="/about">Terms Of Use</a></li>
            <li><a href="/about">Security</a></li>
            <li><a href="/about">Privacy</a></li>
          </ul>
        </div>
      </div>
    </div>
    <div class="footer-cities">
      <div class="container">
        <span class="footer-cities-label">Popular city guides</span>
        <nav class="footer-cities-links" aria-label="City guides">${popular}<a href="/cities" class="footer-cities-all">All cities &#8594;</a></nav>
      </div>
    </div>
    <div class="footer-bottom">
      <div class="container">
        <div class="footer-bottom-item"><span>&#127978;</span> Become a Seller</div>
        <div class="footer-bottom-item"><span>&#128188;</span> Advertise</div>
        <div class="footer-bottom-item"><span>&#127873;</span> Gift Cards</div>
        <div class="footer-bottom-item"><span>&#10067;</span> Help Center</div>
      </div>
    </div>
    <div class="footer-copyright">
      <div class="container">&#169; 2026 KitchenPro.com | All Rights Reserved</div>
    </div>
  </footer>`;
}

module.exports = {
  POPULAR_CITY_SLUGS,
  escapeHtml,
  jsonForScript,
  renderHeader,
  renderCategoryNav,
  renderBreadcrumb,
  renderFooter,
};
