# Twiggy Genie Commerce API (Backend)

Node.js, Express, TypeScript, and PostgreSQL (`pg`) backend implementing authentication, user profile/diet/allergen/address management, restaurant & menu search, single-restaurant carts, two-step order preview & confirmation, order placement via `place_order`, tracking, cancellation, and status simulation.

## Setup

1. Ensure the root `.env.local` defines `DATABASE_URL` pointing to your Supabase PostgreSQL database.
   - This backend reads `DATABASE_URL` **only** (never `NEON_DATABASE_URL`).
   - Do not commit `.env.local`.
2. Optional environment variables:
   - `PORT` (default `4000`)
   - `CORS_ORIGIN` (default `*`)
   - `API_TOKEN_TTL_SECONDS` (default `604800`, 7 days)
   - `CONFIRMATION_TTL_SECONDS` (default `600`, 10 minutes)
   - `DOUBLE_CONFIRM_THRESHOLD_INR` (default `2000`)
3. Install dependencies and run:

```bash
cd backend
npm install
npm run typecheck
npm run build
npm test
npm run dev
```

To run a non-destructive read-only smoke test against the live Supabase database:

```bash
npm run test:live
```

## Schema Compatibility Notes

- Uses the existing 14-table schema in [`database/schema.sql`](./database/schema.sql) with **zero DDL changes**.
- Because `users` has no `password_hash` column, password-authenticated users store a salted `crypto.scrypt` hash (`pw:scrypt:<salt>:<hash>`) inside `users.external_subject`. `external_subject` is never returned in API responses.
- Bearer API tokens are opaque random strings (`tg_...`). Only their 32-byte SHA-256 hash (`bytea`) is stored in `api_tokens.token_hash`.
- Order confirmations generate opaque IDs (`cfg_...`). Only their 32-byte SHA-256 hash is stored in `order_confirmations.confirmation_id_hash`.
- Order placement calls the existing PostgreSQL procedure `CALL place_order($1::uuid, $2::bytea)`.

## Authentication

All protected endpoints require:

```http
Authorization: Bearer <token>
```

Error responses use a consistent format:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Invalid request body",
    "details": []
  }
}
```

## Endpoints

### Health
- `GET /api/health` — Checks server and PostgreSQL connectivity.

### Auth (`/api/auth`)
- `POST /api/auth/signup` — Create account, profile, allergens, and return bearer token.
- `POST /api/auth/login` — Authenticate with email/password and return bearer token.
- `POST /api/auth/logout` *(auth)* — Revoke the current bearer token.
- `GET /api/auth/me` *(auth)* — Return authenticated user and profile.

Example signup:
```bash
curl -X POST http://localhost:4000/api/auth/signup \
  -H "Content-Type: application/json" \
  -d '{
    "email": "alex@example.com",
    "password": "StrongPassword123!",
    "diet": "veg",
    "city": "Bengaluru",
    "budgetInr": 500,
    "allergens": ["peanut"]
  }'
```

### Profile & Allergens (`/api/profile`, auth)
- `GET /api/profile` — Get user diet, city, budget (`budgetInr`), and `allergens`.
- `PUT /api/profile` or `PATCH /api/profile` — Update any subset of `diet`, `city`, `budgetInr`, `allergens`.
- `PUT /api/profile/allergens` — Replace allergen list (`{ "allergens": ["peanut", "dairy"] }`).

Supported diets: `veg`, `jain`, `eggetarian`, `nonveg`.
Supported allergens: `dairy`, `gluten`, `soy`, `peanut`, `tree_nut`, `egg`, `shellfish`.

### Addresses (`/api/addresses`, auth)
- `GET /api/addresses` — List user delivery addresses.
- `POST /api/addresses` — Create delivery address (`line1`, `city`, optional `label`, `line2`, `state`, `postalCode`, `latitude`, `longitude`).
- `PATCH /api/addresses/:addressId` or `PUT /api/addresses/:addressId` — Update address.
- `DELETE /api/addresses/:addressId` — Delete address.

### Restaurants & Menus (`/api/restaurants`)
- `GET /api/restaurants` — Search restaurants with optional query params:
  - `city`, `cuisine`, `q` (or `search`)
  - `diet` (`veg` | `jain` | `eggetarian` | `nonveg`)
  - `excludeAllergens` (or `allergens`, comma-separated or repeated)
  - `minRating` (or `rating`), `priceBand`, `minPriceBand`, `maxPriceBand`, `maxPrice`
  - `isOpen` (`true` | `false`), `sortBy` (`rating` | `name` | `price_band`)
  - `limit` (default `25`, max `120`), `offset` (default `0`)
- `GET /api/restaurants/:restaurantId` — Get restaurant details.
- `GET /api/restaurants/:restaurantId/menu` — Get restaurant menu with each dish's `allergens`, supporting filters:
  - `diet`, `vegType`, `jainFriendly`, `excludeAllergens`, `minPrice`, `maxPrice`, `maxSpice`, `maxPrepMinutes`, `q`, `sortBy` (`price` | `rating` | `prep_minutes` | `name`).

Example search:
```bash
curl "http://localhost:4000/api/restaurants?city=Bengaluru&diet=veg&excludeAllergens=peanut&minRating=4.0&isOpen=true"
curl "http://localhost:4000/api/restaurants/R001/menu?diet=veg&maxPrice=300"
```

### Cart (`/api/cart`, auth)
- `GET /api/cart` — View active cart, restaurant summary, items, `itemCount`, `subtotalInr`, and `version`.
- `POST /api/cart/items` — Add dish (`{ "dishId": "D0001", "quantity": 2, "replaceCart": false }`). Rejects closed restaurants and cross-restaurant additions (`409 CART_RESTAURANT_MISMATCH`) unless `replaceCart: true`.
- `PATCH /api/cart/items/:dishId` or `PUT /api/cart/items/:dishId` — Update quantity (`0` removes the item).
- `DELETE /api/cart/items/:dishId` — Remove item from cart (resets cart restaurant binding when empty).
- `DELETE /api/cart` — Clear active cart.

### Orders (`/api/orders`, auth)
- `POST /api/orders/preview` — Generate unexpired `confirmationId` (`{ "addressId": "<uuid>" }`), compute canonical cart SHA-256 fingerprint, ETA, and `safetyChecks` (`dietOk`, `dietViolations`, `allergenOk`, `allergenViolations`, `budgetExceeded`, `requiresDoubleConfirmation`).
- `POST /api/orders` — Place order (`{ "confirmationId": "cfg_..." }`) using `CALL place_order(...)`. Fails if confirmation is missing (`404`), already used (`409`), expired (`410`), cart changed (`409`), or restaurant closed (`409`).
- `GET /api/orders` — List user orders (`?status=&limit=&offset=`).
- `GET /api/orders/:orderId` — Track order with items and `allowedNextStatuses`.
- `POST /api/orders/:orderId/cancel` — Cancel non-terminal order.
- `POST /api/orders/:orderId/simulate` — Advance order status (`{}` moves to next step: `PLACED` → `ACCEPTED` → `PREPARING` → `OUT_FOR_DELIVERY` → `DELIVERED`, or pass `{ "status": "..." }`).

Example checkout flow:
```bash
curl -X POST http://localhost:4000/api/cart/items \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"dishId":"D0001","quantity":2}'

curl -X POST http://localhost:4000/api/orders/preview \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"addressId\":\"$ADDRESS_ID\"}"

curl -X POST http://localhost:4000/api/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d "{\"confirmationId\":\"$CONFIRMATION_ID\"}"
```
