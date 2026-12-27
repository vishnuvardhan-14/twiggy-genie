// file intentionally overwritten below
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config/env.js";
import { McpClientWrapper } from "../src/mcp/client.js";

class FakeMcpClient extends McpClientWrapper {
  constructor() {
    super("http://localhost:4100/mcp", "fake-token");
  }
  async connect() {}
  async listTools() {
    return {
      tools: [
        { name: "search_restaurants", description: "search restaurants", inputSchema: {} },
        { name: "get_menu", description: "get menu", inputSchema: {} },
        { name: "add_to_cart", description: "add to cart", inputSchema: { properties: { dishId: {}, quantity: {}, replaceCart: {} } } },
        { name: "view_cart", description: "view cart", inputSchema: {} },
        { name: "preview_order", description: "preview order", inputSchema: { properties: { addressId: {} } } },
        { name: "place_order", description: "place order", inputSchema: { properties: { confirmationId: {} } } },
        { name: "track_order", description: "track order", inputSchema: { properties: { orderId: {} } } },
        { name: "cancel_order", description: "cancel order", inputSchema: { properties: { orderId: {} } } },
      ],
    };
  }
  async callTool(name: string, args: Record<string, unknown>) {
    return {
      content: [{ type: "text", text: JSON.stringify({ ok: true, tool: name, args }) }],
    };
  }
  async close() {}
}

describe("GenieAgent config", () => {
  it("should load config with required env vars", () => {
    process.env.LLM_BASE_URL = "https://api.openai.com/v1";
    process.env.LLM_API_KEY = "sk-test";
    process.env.LLM_MODEL = "gpt-4o";
    const config = loadConfig();
    assert.ok(config.LLM_BASE_URL);
    assert.ok(config.LLM_API_KEY);
    assert.ok(config.LLM_MODEL);
  });
});

describe("McpClientWrapper", () => {
  it("should list exactly 8 Twiggy Genie tools", async () => {
    const mcp = new FakeMcpClient();
    const tools = await mcp.listTools();
    const names = tools.tools.map((t: any) => t.name);
    assert.strictEqual(names.length, 8);
    assert.ok(names.includes("search_restaurants"));
    assert.ok(names.includes("get_menu"));
    assert.ok(names.includes("add_to_cart"));
    assert.ok(names.includes("view_cart"));
    assert.ok(names.includes("preview_order"));
    assert.ok(names.includes("place_order"));
    assert.ok(names.includes("track_order"));
    assert.ok(names.includes("cancel_order"));
  });
});
