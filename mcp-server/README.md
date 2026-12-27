# Twiggy Genie MCP Server

Remote **Streamable HTTP** MCP server built with TypeScript and the official `@modelcontextprotocol/sdk`. It exposes **exactly 8 tools** backed by the existing Twiggy Genie Commerce API (`backend/`), delegating all business logic, safety checks, cart rules, and confirmation checks directly to the backend.

## Architecture & Security

- **Endpoint:** `POST /mcp` (stateless Streamable HTTP via `StreamableHTTPServerTransport`).
- **Authentication:** Every request to `/mcp` requires `Authorization: Bearer <token>`, verified directly against the Commerce API's `GET /api/auth/me` (SHA-256 `api_tokens` table).
- **Per-user isolation:** Each authenticated request constructs a fresh `McpServer` and `CommerceApiClient` bound strictly to that caller's bearer token. No user state or session is shared across requests.
- **Confirmation safety:** `place_order` forwards the exact `confirmationId` returned by `preview_order` to `POST /api/orders`, preserving backend single-use, expiration, cart-fingerprint, and closed-restaurant checks.
- **Prompt-injection hygiene:** `search_restaurants` and `get_menu` attach a `dataNote` marking catalog names/descriptions as untrusted data.

## Configuration

The server loads the root `.env.local` (never printing secret values) and accepts optional environment variables:

- `MCP_PORT` (default `4100`)
- `COMMERCE_API_URL` (default `http://localhost:4000`, or `BACKEND_API_URL`)
- `MCP_API_TIMEOUT_MS` (default `10000`)
- `MCP_CORS_ORIGIN` (default `*`)

## Setup & Scripts

Start the Commerce API backend first (`http://localhost:4000`), then:

```bash
cd mcp-server
npm install
npm run typecheck
npm run build
npm test
npm run dev
```

Health check: `GET http://localhost:4100/health`

## Exposed Tools (8)

| Tool | Backend Endpoint | Purpose |
|------|------------------|---------|
| `search_restaurants` | `GET /api/restaurants` | Search restaurants by city, cuisine, keyword, diet, excluded allergens, rating, price band, dish max price, and open status |
| `get_menu` | `GET /api/restaurants/:restaurantId/menu` | Fetch a restaurant's menu with dish allergens and diet/price/spice/prep filters |
| `add_to_cart` | `POST /api/cart/items` | Add dish(es) to the user's single-restaurant cart (blocks closed restaurants & mismatches) |
| `view_cart` | `GET /api/cart` | View the user's active cart, items, subtotal, and cart version |
| `preview_order` | `POST /api/orders/preview` | Generate a single-use unexpired `confirmationId`, ETA, and `safetyChecks` |
| `place_order` | `POST /api/orders` | Place order using the exact valid `confirmationId` from `preview_order` |
| `track_order` | `GET /api/orders/:orderId` | Track order status, items, totals, and allowed next statuses |
| `cancel_order` | `POST /api/orders/:orderId/cancel` | Cancel a non-terminal order |

## Example Tool Calls

List tools over Streamable HTTP:
```bash
curl -X POST http://localhost:4100/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'
```

Search veg, peanut-free restaurants in Bengaluru:
```bash
curl -X POST http://localhost:4100/mcp \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{
    "jsonrpc": "2.0",
    "id": 2,
    "method": "tools/call",
    "params": {
      "name": "search_restaurants",
      "arguments": {
        "city": "Bengaluru",
        "diet": "veg",
        "excludeAllergens": ["peanut"],
        "isOpen": true
      }
    }
  }'
```

Preview and place an order:
```json
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": {
    "name": "preview_order",
    "arguments": { "addressId": "<user-address-uuid>" }
  }
}
```
```json
{
  "jsonrpc": "2.0",
  "id": 4,
  "method": "tools/call",
  "params": {
    "name": "place_order",
    "arguments": { "confirmationId": "cfg_<from-preview-order>" }
  }
}
```
