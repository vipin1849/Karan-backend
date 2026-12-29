# Karan Royal Foods B2B — Backend

Node.js + Express + JWT + bcrypt (bcryptjs) + MySQL (mysql2).
Listens on **0.0.0.0:5100**. Auto-creates the database, auto-migrates tables
(adds missing tables/columns to older databases without deleting data) and
seeds company settings, **171 wholesale products** and demo users on startup
(110 grocery/dairy + 29 Pashu Aahar cattle feed + 3 distilled Water +
29 dealer bulk quintal/ton packs; seed rows are INSERT IGNOREd, so older
databases pick up new seed products without losing owner edits).
Product images in `public/images/products/<slug>.png` are served by Express
static at `/images/products/<slug>.png`; every product's `image_url` points
there (slug = product name lowercased, non-alphanumeric runs become `-`).
All API text is English only.

Company: Karan Royal Foods Private Limited, Village Utrawali,
Aurangabad Road / Anupshahar Road, District Bulandshahr.
Owner: Vipin Kumar · Phone/WhatsApp: 8057905851 · UPI: 8057905851@ptyes · Since 2027.
Godown: `godown_name` / `godown_latitude` (28.365) / `godown_longitude`
(77.985) in settings — owner-editable, used as the tracking start point.

## Run

```bash
cd backend
npm install
cp .env.example .env   # set DB_PASSWORD and JWT_SECRET
npm start              # http://localhost:5100/api/health
```

MySQL/MariaDB must be running. The database `karan_royal_b2b` is created
automatically — or import `mysql/complete.sql` in MySQL Workbench first
(single runnable file: database + tables + settings + 171 products +
demo users + verification counts). It is safe to re-run on a fresh **or**
an older database: missing tables/columns are added, product images are
backfilled where empty, and existing orders/users/settings are kept.

## Demo logins (change before going live)

| Role | Email | Password |
|---|---|---|
| Owner | owner@karanroyal.in | Owner@123 |
| Client (Gupta Kirana Store) | client@gmail.com | Client@123 |
| Delivery | delivery@gmail.com | Delivery@123 |

Login accepts email **or** mobile + password. Blocked or soft-deleted
customers cannot log in (403 / 401). Every login records `last_login_at`
and a row in `sessions` (device list).

## Business rules

- **One minimum order for ALL products: total ≥ ₹500** (`min_order_amount`,
  owner-editable), whatever the pack size. There are no bulk-pack minimums.
- Payments: cash on, UPI on (8057905851@ptyes), online off by default
  (`payment_cash_enabled` / `payment_upi_enabled` / `payment_online_enabled`,
  owner toggles; `payment_cash`/`payment_upi`/`payment_online` booleans are
  also accepted and returned).
- Client history: hidden/deleted orders are excluded, and
  delivered/cancelled orders older than `history_auto_delete_days`
  (default **30**) drop out of the client's list automatically. The owner
  always sees every order. Clients can hide/delete only confirmed,
  cancelled or delivered orders — never placed/preparing/dispatched/
  on-the-way ones.
- Cancelling needs a reason, and is allowed only while the order is
  placed, confirmed or preparing.
- Every order status change writes an `order_status_history` row; order
  detail and tracking return it as `timeline`.
- Delivery OTP (4-digit): the client sees their own OTP, the owner only
  ever sees it masked as `****` (with `otp_verified`, `otp_attempts`,
  `otp_verified_at`), and the delivery partner never receives it. Every
  `verify-otp` attempt increments `otp_attempts`.
- Delivery GPS is accepted only while the partner is on duty.
  `POST /api/delivery/location` accepts `area_name`, stored as the active
  orders' `current_area`.
- Tracking returns `godown`, `shop`, `partner` (name/mobile/vehicle/lat/
  lng/updated_at), `eta_minutes` and `distance_km` from the live partner
  position (or the godown before assignment) to the shop, plus
  `current_area`, `status`, `timeline`, `placed_at`, `delivered_at`.
- Cart is per client and persistent (`cart_items`, unique user+product,
  `saved_for_later` flag). `POST /api/cart/items` adds quantity to the
  existing row (send `mode: "set"` to replace it); totals exclude
  saved-for-later items.
- Prices are always taken from the database, never from the client request.

## Demo-mode notes (production TODO)

- `POST /api/auth/otp/request` returns `demo_otp` in the response.
  Production needs an SMS provider (MSG91/Twilio/etc.) to actually send it.
- `POST /api/auth/forgot-password` returns `demo_reset_token`.
  Production must email/SMS it instead of returning it.
- Online payment (Razorpay) is disabled in settings; keys go in `.env`.

## API summary

Public / auth:
`GET /api/health` · `GET /api/settings/public` ·
`POST /api/auth/register|login|otp/request|otp/verify|forgot-password|reset-password` ·
`GET /api/auth/me` · `GET|PUT /api/auth/profile` (alias `/api/profile`) ·
`POST /api/auth/change-password` · `GET|PUT /api/auth/preferences` ·
`GET /api/auth/devices` ·
`GET /api/products?search=&category=&section=&page=&limit=` · `GET /api/products/categories` ·
(product `section` is computed from `pack_weight_kg`: `<5` small,
`5-50` high, `>=100` dealer; `?section=small|high|dealer` filters,
also on `GET /api/owner/products`) ·
`GET /images/products/<slug>.png` (static)

Client:
`GET|POST|PUT|DELETE /api/addresses[/:id]` · `POST /api/addresses/:id/default` ·
`GET /api/cart` · `POST /api/cart/items` · `PUT|DELETE /api/cart/items/:id` ·
`DELETE /api/cart` ·
`POST /api/orders` (accepts `address_id`, `clear_cart`) ·
`GET /api/orders/my?search=&status=` · `GET /api/orders/:id` ·
`GET /api/orders/:id/tracking` · `POST /api/orders/:id/cancel` (reason required) ·
`POST /api/orders/:id/hide` · `DELETE /api/orders/:id` ·
`GET|POST /api/messages`

Owner (full permission):
`GET /api/owner/dashboard` (clients_total, clients_logged_in_today,
clients_active_7d, monthly_sales last 12 months, counts_by_status) ·
`GET /api/owner/orders` · `GET|DELETE /api/owner/orders/:id` ·
`PUT /api/owner/orders/:id/status` · `POST /api/owner/orders/:id/assign` ·
`GET /api/owner/tracking` (all active orders) ·
`GET|POST /api/owner/clients` (add customer without registration;
password optional, default `Client@123`) ·
`GET|PUT|DELETE /api/owner/clients/:id` (delete is soft: blocked +
`deleted_at`, excluded from list, orders kept) ·
`POST /api/owner/clients/:id/block` `{blocked}` ·
`GET /api/owner/delivery-partners` ·
`GET|POST /api/owner/products` · `PUT|DELETE /api/owner/products/:id`
(soft delete; `?hard=1` for real delete) ·
`GET|PUT /api/owner/settings` (company_name, godown fields, payment
toggles, min_order_amount, history_auto_delete_days) ·
`GET /api/owner/production-summary` ·
`GET /api/owner/messages` · `GET|POST /api/owner/messages/:clientId`

Delivery:
`POST /api/delivery/duty` · `POST /api/delivery/location`
(latitude, longitude, area_name; on duty only) ·
`GET /api/delivery/orders` · `POST /api/delivery/orders/:id/status` ·
`POST /api/delivery/orders/:id/verify-otp`

Responses use `{ success, ... }` with both named fields (`products`,
`orders`, `order`, `settings`, `user`, `token`, `cart`, `items`,
`addresses`, `tracking`, `customer`) and a `data` alias.
Rate limits are sized for 5-second polling: GET 30000 req/15 min/IP,
writes 5000/15 min/IP, auth 500/15 min/IP.

## Test

With MariaDB/MySQL + backend running:

```bash
npm test   # test/e2e.js — 157 checks, exits non-zero on failure
```

The history auto-delete check backdates one delivered order directly in
the test database using the same `DB_*` variables as the backend.

## Regenerate the SQL file

`mysql/complete.sql` is generated from `src/schema.js` + `src/seedData.js`
so it always matches the auto-migrate seed:

```bash
npm run generate-sql
```
