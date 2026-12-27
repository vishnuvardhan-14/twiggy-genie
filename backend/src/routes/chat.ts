import { Router } from "express";
import OpenAI from "openai";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import type { DbPool } from "../db/types";
import { extractBearerToken } from "../middleware/auth";

class BackendMcpClient {
  private client: Client;
  private transport: StreamableHTTPClientTransport;

  constructor(bearerToken: string, mcpServerUrl: string) {
    this.transport = new StreamableHTTPClientTransport(new URL(mcpServerUrl), {
      requestInit: {
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          Accept: "application/json, text/event-stream",
        },
      },
    });
    this.client = new Client({
      name: "twiggy-genie-backend-mcp-client",
      version: "1.0.0",
    });
  }

  async connect() {
    await this.client.connect(this.transport);
  }

  async listTools() {
    return this.client.listTools();
  }

  async callTool(name: string, argumentsObj: Record<string, unknown>) {
    return await this.client.callTool({ name, arguments: argumentsObj });
  }

  async close() {
    try {
      await this.transport.close();
    } catch {}
  }
}

export function createChatRouter(_db: DbPool, requireAuth: any): Router {
  const router = Router();

  router.post("/", requireAuth, async (req: any, res): Promise<any> => {
    try {
      const { messages, userProfile, selectedAddressId } = req.body;
      const bearerToken = extractBearerToken(req.headers.authorization);
      const mcpServerUrl = process.env.MCP_SERVER_URL || "http://localhost:4100/mcp";
      if (!bearerToken) {
        return res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Missing or malformed Authorization Bearer token" } });
      }
      const llmApiKey = process.env.LLM_API_KEY;
      const llmBaseUrl = process.env.LLM_BASE_URL || "https://api.openai.com/v1";
      const llmModel = process.env.LLM_MODEL || "gpt-4o";

      if (!llmApiKey) {
        return res.status(500).json({ error: { code: "LLM_NOT_CONFIGURED", message: "LLM API key is not configured on server." } });
      }
      if (!messages || !Array.isArray(messages)) {
        return res.status(400).json({ error: { code: "INVALID_REQUEST", message: "Messages array required." } });
      }

      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders();

      const openai = new OpenAI({ apiKey: llmApiKey, baseURL: llmBaseUrl });
      const mcpClient = new BackendMcpClient(bearerToken, mcpServerUrl);
      await mcpClient.connect();

      try {
        const toolsList = await mcpClient.listTools();
        const openaiTools = toolsList.tools.map((t: any) => ({
          type: "function" as const,
          function: { name: t.name, description: t.description, parameters: t.inputSchema },
        }));

        const systemPrompt = {
          role: "system" as const,
          content: `You are Twiggy Genie, an expert food-ordering AI assistant. Help user search restaurants, view menus, manage cart, preview and place orders. Respect diet (${userProfile?.diet || 'none'}), allergens (${userProfile?.allergens?.join(', ') || 'none'}), budget (₹${userProfile?.budgetInr || 1000}). Always preview before placing. To set an item's quantity to an exact number, call add_to_cart with mode='set' (sets exact quantity); use add_to_cart with mode='add' (default) only to add new items. If the restaurant and dish are already known from the conversation, do NOT search restaurants or fetch the menu again. After a successful cart update, call view_cart exactly once to verify, then respond. Never call the same tool more than once for the same request. Do not repeat tool calls. ${selectedAddressId ? `Use this delivery addressId for preview_order: ${selectedAddressId}.` : 'If the user has no saved address, ask them to add one first.'} When describing an order's status in your reply, use only the status returned by track_order/cancel_order: PLACED means the order is active and has not been cancelled; ACCEPTED means accepted by the restaurant; PREPARING means being prepared; OUT_FOR_DELIVERY means out for delivery / on its way; DELIVERED means delivered; CANCELLED means cancelled. Never say "on its way", "dispatched", or "out for delivery" unless the order status is OUT_FOR_DELIVERY or DELIVERED. For a PLACED order, state that it remains active and has not been cancelled.`,
        };

        let currentMessages: any[] = [systemPrompt, ...messages.map((m: any) => ({
          role: m.role,
          content: m.content || null,
          ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
          ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
        }))];

        let iterations = 0;
        while (iterations < 6) {
          iterations++;
          const stream = await openai.chat.completions.create({
            model: llmModel,
            messages: currentMessages,
            tools: openaiTools,
            stream: true,
          });

          let fullContent = "";
          let toolCallsMap: Record<number, { id: string; name: string; args: string; extra_content?: any }> = {};

          for await (const chunk of stream) {
            const delta = chunk.choices[0]?.delta;
            if (delta?.content) {
              fullContent += delta.content;
              res.write(`data: ${JSON.stringify({ type: "content", data: delta.content })}\n\n`);
            }
            if (delta?.tool_calls) {
              for (const tc of delta.tool_calls) {
                if (!toolCallsMap[tc.index]) toolCallsMap[tc.index] = { id: tc.id || "", name: "", args: "", extra_content: (tc as any).extra_content };
                if (tc.id) toolCallsMap[tc.index].id = tc.id;
                if (tc.function?.name) toolCallsMap[tc.index].name += tc.function.name;
                if (tc.function?.arguments) toolCallsMap[tc.index].args += tc.function.arguments;
                const ec = (tc as any).extra_content;
                if (ec) toolCallsMap[tc.index].extra_content = ec;
              }
            }
          }

          const seenIds = new Set<string>();
          const toolCallsArray = Object.values(toolCallsMap).filter((tc) => {
            if (!tc.id) return true;
            if (seenIds.has(tc.id)) return false;
            seenIds.add(tc.id);
            return true;
          });
          if (toolCallsArray.length > 0) {
            currentMessages.push({
              role: "assistant",
              content: fullContent || null,
              tool_calls: toolCallsArray.map(tc => {
                const entry: any = { id: tc.id, type: "function", function: { name: tc.name, arguments: tc.args } };
                if (tc.extra_content) entry.extra_content = tc.extra_content;
                return entry;
              }),
            });

            for (const tc of toolCallsArray) {
              let parsedArgs = {};
              try { parsedArgs = JSON.parse(tc.args); } catch {}
              res.write(`data: ${JSON.stringify({ type: "tool", data: { status: "calling", name: tc.name, args: parsedArgs } })}\n\n`);

              let toolResult;
              try { toolResult = await mcpClient.callTool(tc.name, parsedArgs); } catch (err: any) { toolResult = { error: err.message }; }
              res.write(`data: ${JSON.stringify({ type: "tool", data: { status: "result", name: tc.name, args: parsedArgs, result: toolResult } })}\n\n`);

              currentMessages.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify(toolResult) });
            }
            continue;
          }
          break;
        }
      } finally {
        await mcpClient.close();
      }
      res.write(`data: ${JSON.stringify({ type: "done", data: null })}\n\n`);
      res.end();
    } catch (err: any) {
      // Surface the full underlying cause (e.g. Node fetch "fetch failed" + nested cause)
      // without ever exposing secrets.
      let detail = err?.message ?? String(err);
      let cause = err?.cause;
      const chain: string[] = [];
      let depth = 0;
      while (cause && depth < 5) {
        chain.push(cause?.message ?? String(cause));
        cause = cause?.cause;
        depth++;
      }
      if (chain.length > 0) {
        console.error("Chat/MCP failure:", detail, "| cause chain:", chain.join(" -> "));
        detail = `${detail} (cause: ${chain.join(" -> ")})`;
      } else {
        console.error("Chat/MCP failure:", detail);
      }
      if (!res.headersSent) {
        res.status(500).json({ error: { code: "CHAT_ERROR", message: detail } });
      } else {
        res.write(`data: ${JSON.stringify({ type: "error", data: detail })}\n\n`);
        res.end();
      }
    }
  });

  return router;
}

