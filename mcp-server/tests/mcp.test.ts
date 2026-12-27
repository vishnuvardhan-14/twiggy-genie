import assert from "node:assert/strict";
import crypto from "node:crypto";
import http from "node:http";
import { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createMcpApp } from "../src/app";
import { MCP_TOOL_NAMES } from "../src/mcp/createServer";

interface FakeUserState {
  id: string;
  email: string;
  token: string;
  addressId: string;
  cart: {
    restaurantId: string | null;
    items: Array<{ dishId: string; quantity: number; priceInr: number }>;
    version: number;
  };
  confirmations: Map<
    string,
    { addressId: string; cartVersion: number; used: boolean; expiresAt: number }
  >;
  orders: Map<
    string,
    {
      id: string;
      status: "PLACED" | "CANCELLED";
      restaurantId: string;
      totalInr: number;
      items: Array<{ dishId: string; quantity: number; unitPriceInr: number }>;
    }
  >;
}

function createFakeCommerceApi() {
  const userA: FakeUserState = {
    id: "11111111-1111-4111-8111-111111111111",
    email: "alice@example.com",
    token: "tg_token_alice",
    addressId: "aaaa1111-1111-4111-8111-111111111111",
    cart: { restaurantId: null, items: [], version: 0 },
    confirmations: new Map(),
    orders: new Map(),
  };

  const userB: FakeUserState = {
    id: "22222222-2222-4222-8222-222222222222",
    email: "bob@example.com",
    token: "tg_token_bob",
    addressId: "bbbb2222-2222-4222-8222-222222222222",
    cart: { restaurantId: null, items: [], version: 0 },
    confirmations: new Map(),
    orders: new Map(),
  };

  const usersByToken = new Map<string, FakeUserState>([
    [userA.token, userA],
    [userB.token, userB],
  ]);

  const dishes = new Map<
    string,
    { id: string; restaurantId: string; name: string; priceInr: number; isOpen: boolean }
  >([
    ["D0001", { id: "D0001", restaurantId: "R001", name: "Masala Dosa", priceInr: 150, isOpen: true }],
    ["D0026", { id: "D0026", restaurantId: "R002", name: "Mumbai Dosa", priceInr: 220, isOpen: true }],
    ["D0301", { id: "D0301", restaurantId: "R013", name: "Closed Chaat", priceInr: 90, isOpen: false }],
  ]);

  const lastQueries: URL[] = [];

  const sendJson = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json" });
    res.end(JSON.stringify(body));
  };

  const readBody = (req: http.IncomingMessage): Promise<Record<string, unknown>> =>
    new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c as Buffer));
      req.on("end", () => {
        if (chunks.length === 0) return resolve({});
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch (err) {
          reject(err);
        }
      });
      req.on("error", reject);
    });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    lastQueries.push(url);

    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : null;
    const user = token ? usersByToken.get(token) : undefined;

    if (!user) {
      sendJson(res, 401, {
        error: { code: "UNAUTHORIZED", message: "Invalid or missing bearer token" },
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/auth/me") {
      sendJson(res, 200, {
        user: { id: user.id, email: user.email },
        profile: { userId: user.id, email: user.email, diet: "veg", city: "Bengaluru", budgetInr: 500, allergens: ["peanut"] },
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/restaurants") {
      sendJson(res, 200, {
        restaurants: [
          {
            id: "R001",
            name: "Chaat Hub 1",
            city: url.searchParams.get("city") ?? "Bengaluru",
            cuisine: "South Indian",
            description: "South Indian favourites.",
            isOpen: true,
            rating: 4.7,
            priceBand: 2,
          },
        ],
        pagination: { total: 1, limit: 25, offset: 0 },
      });
      return;
    }

    const menuMatch = url.pathname.match(/^\/api\/restaurants\/([^/]+)\/menu$/);
    if (req.method === "GET" && menuMatch) {
      const restaurantId = decodeURIComponent(menuMatch[1]);
      if (restaurantId === "R999") {
        sendJson(res, 404, {
          error: { code: "RESTAURANT_NOT_FOUND", message: "Restaurant R999 not found" },
        });
        return;
      }
      sendJson(res, 200, {
        restaurant: { id: restaurantId, name: "Chaat Hub 1", isOpen: true },
        dishes: [{ id: "D0001", restaurantId, name: "Masala Dosa", priceInr: 150, vegType: "veg", jainFriendly: true, allergens: [] }],
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/cart") {
      const subtotalInr = user.cart.items.reduce((s, i) => s + i.quantity * i.priceInr, 0);
      sendJson(res, 200, {
        id: "cart-" + user.id,
        status: "active",
        restaurantId: user.cart.restaurantId,
        version: user.cart.version,
        items: user.cart.items,
        itemCount: user.cart.items.reduce((s, i) => s + i.quantity, 0),
        subtotalInr,
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/cart/items") {
      const body = await readBody(req);
      const dish = dishes.get(String(body.dishId));
      const qty = Number(body.quantity ?? 1);
      if (!dish) {
        sendJson(res, 404, { error: { code: "DISH_NOT_FOUND", message: "Dish not found" } });
        return;
      }
      if (!dish.isOpen) {
        sendJson(res, 409, { error: { code: "RESTAURANT_CLOSED", message: "Restaurant is closed" } });
        return;
      }
      if (user.cart.restaurantId && user.cart.restaurantId !== dish.restaurantId && !body.replaceCart) {
        sendJson(res, 409, { error: { code: "CART_RESTAURANT_MISMATCH", message: "Single restaurant cart" } });
        return;
      }
      if (body.replaceCart && user.cart.restaurantId !== dish.restaurantId) {
        user.cart.items = [];
      }
      user.cart.restaurantId = dish.restaurantId;
      const existing = user.cart.items.find((i) => i.dishId === dish.id);
      if (existing) existing.quantity += qty;
      else user.cart.items.push({ dishId: dish.id, quantity: qty, priceInr: dish.priceInr });
      user.cart.version += 1;

      sendJson(res, 201, {
        id: "cart-" + user.id,
        restaurantId: user.cart.restaurantId,
        version: user.cart.version,
        items: user.cart.items,
        subtotalInr: user.cart.items.reduce((s, i) => s + i.quantity * i.priceInr, 0),
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/orders/preview") {
      const body = await readBody(req);
      if (user.cart.items.length === 0 || !user.cart.restaurantId) {
        sendJson(res, 400, { error: { code: "CART_EMPTY", message: "Your active cart is empty" } });
        return;
      }
      if (body.addressId !== user.addressId) {
        sendJson(res, 404, { error: { code: "ADDRESS_NOT_FOUND", message: "Address not found" } });
        return;
      }
      const confirmationId = `cfg_${crypto.randomBytes(12).toString("hex")}`;
      user.confirmations.set(confirmationId, {
        addressId: user.addressId,
        cartVersion: user.cart.version,
        used: false,
        expiresAt: Date.now() + 600_000,
      });
      const totalInr = user.cart.items.reduce((s, i) => s + i.quantity * i.priceInr, 0);
      sendJson(res, 200, {
        confirmationId,
        expiresAt: new Date(Date.now() + 600_000).toISOString(),
        totalInr,
        safetyChecks: { dietOk: true, allergenOk: true, requiresDoubleConfirmation: totalInr > 2000 },
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/orders") {
      const body = await readBody(req);
      const confId = String(body.confirmationId ?? "");
      const conf = user.confirmations.get(confId);
      if (!conf) {
        sendJson(res, 404, { error: { code: "CONFIRMATION_NOT_FOUND", message: "Order confirmation ID was not found" } });
        return;
      }
      if (conf.used) {
        sendJson(res, 409, { error: { code: "CONFIRMATION_ALREADY_USED", message: "Already used" } });
        return;
      }
      if (conf.expiresAt <= Date.now()) {
        sendJson(res, 410, { error: { code: "CONFIRMATION_EXPIRED", message: "Expired" } });
        return;
      }
      if (conf.cartVersion !== user.cart.version) {
        sendJson(res, 409, { error: { code: "CART_CHANGED", message: "Cart changed after preview" } });
        return;
      }
      conf.used = true;
      const orderId = crypto.randomUUID();
      const totalInr = user.cart.items.reduce((s, i) => s + i.quantity * i.priceInr, 0);
      const order = {
        id: orderId,
        status: "PLACED" as const,
        restaurantId: user.cart.restaurantId!,
        totalInr,
        items: user.cart.items.map((i) => ({ dishId: i.dishId, quantity: i.quantity, unitPriceInr: i.priceInr })),
      };
      user.orders.set(orderId, order);
      user.cart = { restaurantId: null, items: [], version: 0 };
      sendJson(res, 201, order);
      return;
    }

    const orderMatch = url.pathname.match(/^\/api\/orders\/([^/]+)$/);
    if (req.method === "GET" && orderMatch) {
      const order = user.orders.get(decodeURIComponent(orderMatch[1]));
      if (!order) {
        sendJson(res, 404, { error: { code: "ORDER_NOT_FOUND", message: "Order not found" } });
        return;
      }
      sendJson(res, 200, order);
      return;
    }

    const cancelMatch = url.pathname.match(/^\/api\/orders\/([^/]+)\/cancel$/);
    if (req.method === "POST" && cancelMatch) {
      const order = user.orders.get(decodeURIComponent(cancelMatch[1]));
      if (!order) {
        sendJson(res, 404, { error: { code: "ORDER_NOT_FOUND", message: "Order not found" } });
        return;
      }
      if (order.status === "CANCELLED") {
        sendJson(res, 409, { error: { code: "ORDER_TERMINAL", message: "Order is already terminal" } });
        return;
      }
      order.status = "CANCELLED";
      sendJson(res, 200, order);
      return;
    }

    sendJson(res, 404, { error: { code: "NOT_FOUND", message: "Not found" } });
  });

  return { server, userA, userB, lastQueries };
}

async function connectMcpClient(mcpUrl: string, token: string): Promise<Client> {
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
  const client = new Client({ name: "twiggy-test-client", version: "1.0.0" });
  await client.connect(transport);
  return client;
}

function parseToolJson(result: Awaited<ReturnType<Client["callTool"]>>) {
  const content = result.content as Array<{ type: string; text: string }>;
  return JSON.parse(content[0].text);
}

describe("Twiggy Genie MCP Server", () => {
  it("enforces bearer auth, exposes exact 8 tools, runs full tool flow, and isolates users", async () => {
    const fakeApi = createFakeCommerceApi();
    await new Promise<void>((resolve) => fakeApi.server.listen(0, "127.0.0.1", resolve));
    const apiPort = (fakeApi.server.address() as AddressInfo).port;
    const apiBaseUrl = `http://127.0.0.1:${apiPort}`;

    const mcpApp = createMcpApp({ commerceApiBaseUrl: apiBaseUrl });
    const mcpHttpServer = http.createServer(mcpApp);
    await new Promise<void>((resolve) => mcpHttpServer.listen(0, "127.0.0.1", resolve));
    const mcpPort = (mcpHttpServer.address() as AddressInfo).port;
    const mcpUrl = `http://127.0.0.1:${mcpPort}/mcp`;

    let clientA: Client | null = null;
    let clientB: Client | null = null;

    try {
      // Health endpoint works without auth
      const healthRes = await fetch(`http://127.0.0.1:${mcpPort}/health`);
      assert.equal(healthRes.status, 200);

      // Missing bearer token -> 401
      const noAuthRes = await fetch(mcpUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      assert.equal(noAuthRes.status, 401);

      // Invalid bearer token -> 401
      const badAuthRes = await fetch(mcpUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer tg_invalid_token",
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      });
      assert.equal(badAuthRes.status, 401);

      // Stateless Streamable HTTP rejects GET/DELETE with 405 once authenticated
      const getRes = await fetch(mcpUrl, {
        method: "GET",
        headers: { Authorization: `Bearer ${fakeApi.userA.token}` },
      });
      assert.equal(getRes.status, 405);

      const delRes = await fetch(mcpUrl, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${fakeApi.userA.token}` },
      });
      assert.equal(delRes.status, 405);

      // Connect two separate authenticated MCP clients
      clientA = await connectMcpClient(mcpUrl, fakeApi.userA.token);
      clientB = await connectMcpClient(mcpUrl, fakeApi.userB.token);

      // Exactly 8 required tools exposed
      const toolList = await clientA.listTools();
      const names = toolList.tools.map((t) => t.name).sort();
      assert.deepEqual(names, [...MCP_TOOL_NAMES].sort());
      assert.equal(toolList.tools.length, 8);

      // 1. search_restaurants
      const searchRes = await clientA.callTool({
        name: "search_restaurants",
        arguments: { city: "Bengaluru", diet: "veg", excludeAllergens: ["peanut"], isOpen: true },
      });
      assert.equal(searchRes.isError ?? false, false);
      const searchBody = parseToolJson(searchRes);
      assert.equal(searchBody.restaurants[0].id, "R001");
      assert.ok(typeof searchBody.dataNote === "string");

      const searchQuery = fakeApi.lastQueries.find((u) => u.pathname === "/api/restaurants");
      assert.equal(searchQuery?.searchParams.get("excludeAllergens"), "peanut");
      assert.equal(searchQuery?.searchParams.get("isOpen"), "true");

      // 2. get_menu
      const menuRes = await clientA.callTool({
        name: "get_menu",
        arguments: { restaurantId: "R001", diet: "veg", maxPrice: 200 },
      });
      assert.equal(menuRes.isError ?? false, false);
      const menuBody = parseToolJson(menuRes);
      assert.equal(menuBody.dishes[0].id, "D0001");
      assert.ok(typeof menuBody.dataNote === "string");

      // 3. add_to_cart (closed restaurant rejected)
      const closedRes = await clientA.callTool({
        name: "add_to_cart",
        arguments: { dishId: "D0301", quantity: 1 },
      });
      assert.equal(closedRes.isError, true);
      assert.equal(parseToolJson(closedRes).error.code, "RESTAURANT_CLOSED");

      // add_to_cart (valid item)
      const addRes = await clientA.callTool({
        name: "add_to_cart",
        arguments: { dishId: "D0001", quantity: 2 },
      });
      assert.equal(addRes.isError ?? false, false);
      assert.equal(parseToolJson(addRes).subtotalInr, 300);

      // add_to_cart (cross-restaurant mismatch rejected)
      const mismatchRes = await clientA.callTool({
        name: "add_to_cart",
        arguments: { dishId: "D0026", quantity: 1 },
      });
      assert.equal(mismatchRes.isError, true);
      assert.equal(parseToolJson(mismatchRes).error.code, "CART_RESTAURANT_MISMATCH");

      // 4. view_cart (User A sees items, User B sees empty cart -> strict isolation!)
      const cartA = parseToolJson(await clientA.callTool({ name: "view_cart", arguments: {} }));
      const cartB = parseToolJson(await clientB.callTool({ name: "view_cart", arguments: {} }));
      assert.equal(cartA.itemCount, 2);
      assert.equal(cartB.itemCount, 0);

      // 5. preview_order (User B cannot preview with empty cart)
      const previewB = await clientB.callTool({
        name: "preview_order",
        arguments: { addressId: fakeApi.userB.addressId },
      });
      assert.equal(previewB.isError, true);
      assert.equal(parseToolJson(previewB).error.code, "CART_EMPTY");

      const previewA = await clientA.callTool({
        name: "preview_order",
        arguments: { addressId: fakeApi.userA.addressId },
      });
      assert.equal(previewA.isError ?? false, false);
      const previewBody = parseToolJson(previewA);
      assert.ok(previewBody.confirmationId.startsWith("cfg_"));

      // 6. place_order (wrong confirmationId fails; User B cannot use User A's confirmationId)
      const badConf = await clientA.callTool({
        name: "place_order",
        arguments: { confirmationId: "cfg_wrong" },
      });
      assert.equal(badConf.isError, true);
      assert.equal(parseToolJson(badConf).error.code, "CONFIRMATION_NOT_FOUND");

      const hijackAttempt = await clientB.callTool({
        name: "place_order",
        arguments: { confirmationId: previewBody.confirmationId },
      });
      assert.equal(hijackAttempt.isError, true);
      assert.equal(parseToolJson(hijackAttempt).error.code, "CONFIRMATION_NOT_FOUND");

      // Valid confirmationId succeeds for User A
      const placeRes = await clientA.callTool({
        name: "place_order",
        arguments: { confirmationId: previewBody.confirmationId },
      });
      assert.equal(placeRes.isError ?? false, false);
      const placedOrder = parseToolJson(placeRes);
      assert.equal(placedOrder.status, "PLACED");
      assert.equal(placedOrder.totalInr, 300);

      // Reusing confirmationId fails
      const reuseRes = await clientA.callTool({
        name: "place_order",
        arguments: { confirmationId: previewBody.confirmationId },
      });
      assert.equal(reuseRes.isError, true);
      assert.equal(parseToolJson(reuseRes).error.code, "CONFIRMATION_ALREADY_USED");

      // 7. track_order (User B cannot track User A's order)
      const trackB = await clientB.callTool({
        name: "track_order",
        arguments: { orderId: placedOrder.id },
      });
      assert.equal(trackB.isError, true);
      assert.equal(parseToolJson(trackB).error.code, "ORDER_NOT_FOUND");

      const trackA = await clientA.callTool({
        name: "track_order",
        arguments: { orderId: placedOrder.id },
      });
      assert.equal(trackA.isError ?? false, false);
      assert.equal(parseToolJson(trackA).status, "PLACED");

      // 8. cancel_order (User B cannot cancel User A's order; User A cancels once, second fails)
      const cancelB = await clientB.callTool({
        name: "cancel_order",
        arguments: { orderId: placedOrder.id },
      });
      assert.equal(cancelB.isError, true);
      assert.equal(parseToolJson(cancelB).error.code, "ORDER_NOT_FOUND");

      const cancelA = await clientA.callTool({
        name: "cancel_order",
        arguments: { orderId: placedOrder.id },
      });
      assert.equal(cancelA.isError ?? false, false);
      assert.equal(parseToolJson(cancelA).status, "CANCELLED");

      const cancelAgain = await clientA.callTool({
        name: "cancel_order",
        arguments: { orderId: placedOrder.id },
      });
      assert.equal(cancelAgain.isError, true);
      assert.equal(parseToolJson(cancelAgain).error.code, "ORDER_TERMINAL");
    } finally {
      if (clientA) await clientA.close();
      if (clientB) await clientB.close();
      await new Promise<void>((resolve) => mcpHttpServer.close(() => resolve()));
      await new Promise<void>((resolve) => fakeApi.server.close(() => resolve()));
    }
  });
});
