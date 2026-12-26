// Escape untrusted text before inserting it into HTML
function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatPrice(amount) {
  return '\u20B9' + Number(amount || 0).toLocaleString('en-IN');
}

// Deterministic rating derived from the product id (stable across reloads)
function productRating(id) {
  const n = Math.abs(Number(id) || 0);
  return (4 + ((n * 37) % 10) / 10).toFixed(1);
}

function productRatingCount(id) {
  const n = Math.abs(Number(id) || 0);
  return 50 + ((n * 73) % 250);
}

// Lightweight non-blocking toast notification
function showToast(message, type) {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    container.setAttribute('role', 'status');
    container.setAttribute('aria-live', 'polite');
    document.body.appendChild(container);
  }
  const toast = document.createElement('div');
  toast.className = 'toast' + (type === 'error' ? ' toast-error' : '');
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(function () {
    toast.classList.add('toast-hide');
    setTimeout(function () {
      if (toast.parentNode) toast.parentNode.removeChild(toast);
    }, 250);
  }, 2200);
}

// Cart functionality
function getCart() {
  try {
    const cart = JSON.parse(localStorage.getItem('cart') || '[]');
    return Array.isArray(cart) ? cart : [];
  } catch (e) {
    return [];
  }
}

function saveCart(cart) {
  localStorage.setItem('cart', JSON.stringify(cart));
  updateCartCount();
}

async function addToCart(productId, options) {
  options = options || {};
  try {
    const res = await fetch('/api/products/' + encodeURIComponent(productId));
    const data = await res.json();
    if (!data.success) {
      showToast('Product not found', 'error');
      return false;
    }

    const product = data.product;
    const cart = getCart();
    const existingItem = cart.find(function (item) { return item.id === product.id; });
    const newQty = (existingItem ? existingItem.quantity : 0) + 1;

    if (newQty > product.stock) {
      showToast('Sorry, only ' + product.stock + ' left in stock', 'error');
      return false;
    }

    if (existingItem) {
      existingItem.quantity = newQty;
    } else {
      cart.push({
        id: product.id,
        name: product.name,
        price: product.price,
        oldPrice: product.oldPrice || null,
        image: product.image || '\uD83C\uDF73',
        quantity: 1
      });
    }

    saveCart(cart);
    if (!options.silent) showToast('Added to cart!');
    return true;
  } catch (e) {
    showToast('Could not add to cart. Please try again.', 'error');
    return false;
  }
}

async function buyNow(productId) {
  const added = await addToCart(productId, { silent: true });
  if (added) window.location.href = '/cart';
}

function updateCartCount() {
  const cart = getCart();
  const count = cart.reduce(function (sum, item) { return sum + item.quantity; }, 0);
  document.querySelectorAll('.cart-count').forEach(function (el) {
    el.textContent = count;
  });
}

// Mobile menu toggle
function toggleMenu() {
  const navLinks = document.querySelector('.nav-links');
  const menuToggle = document.querySelector('.menu-toggle');
  if (!navLinks || !menuToggle) return;
  navLinks.classList.toggle('active');
  menuToggle.classList.toggle('active');
}

// Close mobile menu when clicking a link
document.querySelectorAll('.nav-links a').forEach(function (link) {
  link.addEventListener('click', function () {
    const navLinks = document.querySelector('.nav-links');
    const menuToggle = document.querySelector('.menu-toggle');
    if (navLinks && navLinks.classList.contains('active')) {
      navLinks.classList.remove('active');
      menuToggle.classList.remove('active');
    }
  });
});

// Header search: go to the products page with the query
function initSearch() {
  const input = document.getElementById('searchInput');
  if (!input) return;
  const form = input.closest('.search-bar');
  function go() {
    const q = input.value.trim();
    window.location.href = '/products' + (q ? '?search=' + encodeURIComponent(q) : '');
  }
  if (form) {
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      go();
    });
    const btn = form.querySelector('button');
    if (btn) btn.addEventListener('click', function (e) { e.preventDefault(); go(); });
  }
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); go(); }
  });
}

// Initialize cart count on page load
document.addEventListener('DOMContentLoaded', updateCartCount);
document.addEventListener('DOMContentLoaded', initSearch);
