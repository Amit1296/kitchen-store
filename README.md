# KitchenPro — Kitchen Equipment E-Commerce Store

A small Express storefront with a product catalogue, cart, checkout, and an admin dashboard for managing products and orders.

## Requirements

- Node.js 20 or newer (tested on Node 24)

## Getting started

```bash
npm install
npm start
```

- Store: http://localhost:3000
- Admin: http://localhost:3000/admin

## Admin login

Default credentials (for local development):

- Username: `admin`
- Password: `kitchenpro123`

Override them with environment variables before starting the server:

```powershell
$env:ADMIN_USERNAME = "your-user"
$env:ADMIN_PASSWORD = "a-strong-password"
npm start
```

The admin API is protected by an HttpOnly session cookie (8 hour expiry) and repeated failed logins are rate-limited.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | Port the server listens on |
| `DATA_DIR` | `./data` | Folder containing the JSON data files |
| `ADMIN_USERNAME` | `admin` | Admin dashboard username |
| `ADMIN_PASSWORD` | `kitchenpro123` | Admin dashboard password |
| `SITE_URL` | `https://kitchenpro-store.onrender.com` | Public base URL used in canonical links, structured data and `sitemap.xml` |

## Project structure

```
server.js              Express app (API, auth, validation, page routes)
lib/cities/            Hand-written local content for each city guide (one file per city)
lib/city-pages.js      Server-side HTML renderer for /cities and /cities/:slug
lib/site-shell.js      Shared header, navigation, breadcrumb and footer markup
admin/admin.html       Admin dashboard (login, products, orders)
public/                Storefront pages, CSS, JS, 404 page, robots.txt
data/                  JSON data files (products, orders, messages, subscribers)
test/api.test.js       API, page and security tests (node:test)
```

## City kitchen guides

The store serves server-rendered city guide pages so search engines and visitors get complete HTML without client-side rendering:

- `GET /cities` - hub page listing all 30 cities grouped by region (north, west, central, south, east), with ordering FAQs and links to every guide.
- `GET /cities/:slug` - individual city guide (for example `/cities/delhi`, `/cities/bengaluru`, `/cities/guwahati`). Unknown slugs fall through to the custom HTML 404 page.
- `GET /sitemap.xml` - dynamic sitemap covering the store pages, every product and all city guides.
- `GET /robots.txt` - static file in `public/` pointing crawlers to the sitemap.

Every city has its own hand-written file under `lib/cities/<region>/<slug>.js` with a teaser, quick facts, two intro paragraphs, a local food-culture section, four catalogue product recommendations, three cooking tips, local areas, four city-specific FAQs and nearby-city links. `lib/cities/index.js` assembles the files and fails fast if a slug, region or nearby reference is wrong.

Each page sets a unique `<title>`, meta description, canonical URL, Open Graph tags and JSON-LD (`BreadcrumbList`, `WebPage`, `FAQPage`, plus `ItemList` for product picks). Product prices are read from `data/products.json` on every request, so they always match the live catalogue. The pages stay factual: KitchenPro is described as an online-only store with no showrooms in these cities, with free delivery above ₹499, 18% GST at checkout and a 7-day return policy.

To add a city, create `lib/cities/<region>/<slug>.js`, register the slug in `lib/cities/index.js`, run `npm test`, and rebuild/deploy.

## Data files

All persistence is plain JSON in `data/`:

- `products.json` — catalogue
- `orders.json` — placed orders
- `messages.json` — contact form submissions
- `subscribers.json` — newsletter emails

Writes are atomic (temp file + rename). Back up the `data/` folder to keep a snapshot.

## Business rules implemented on the server

- Product prices and totals are recalculated from `products.json`; client-supplied prices/totals are ignored.
- GST is 18% of the subtotal (`tax = round(subtotal * 0.18)`, `total = subtotal + tax`).
- Stock is checked before an order is accepted and decremented after it is placed.
- Product and order payloads are validated; invalid requests return `400` with an `errors` array.
- Unexpected errors return a generic JSON message — stack traces are never sent to clients.

## Testing

```bash
npm test
```

The tests run against a temporary copy of the data folder and do not modify the real data.

## Notes

- The storefront escapes all dynamic text before rendering to prevent stored XSS.
- Admin routes require a session; unauthenticated API calls return `401`.
- Product images are emoji icons (the `image` field), defaulting to 🍳.
