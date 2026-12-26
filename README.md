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

## Project structure

```
server.js              Express app (API, auth, validation, page routes)
admin/admin.html       Admin dashboard (login, products, orders)
public/                Storefront pages, CSS, JS, 404 page
data/                  JSON data files (products, orders, messages, subscribers)
test/api.test.js       API and security tests (node:test)
```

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
