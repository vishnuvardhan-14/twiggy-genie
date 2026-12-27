import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import cors from "cors";
import express, { Express, Request, Response } from "express";
import helmet from "helmet";
import { createBearerAuthMiddleware } from "./auth/bearer";
import { createTwiggyMcpServer } from "./mcp/createServer";

export interface CreateMcpAppOptions {
  commerceApiBaseUrl: string;
  requestTimeoutMs?: number;
  corsOrigin?: string;
  fetchImpl?: typeof fetch;
}

export function createMcpApp(options: CreateMcpAppOptions): Express {
  const app = express();
  const corsOrigin = options.corsOrigin ?? "*";

  app.use(helmet());
  app.use(
    cors({
      origin: corsOrigin === "*" ? true : corsOrigin.split(",").map((s) => s.trim()),
      credentials: corsOrigin !== "*",
      exposedHeaders: ["Mcp-Session-Id"],
    })
  );
  app.use(express.json({ limit: "256kb" }));

  app.get("/health", (_req: Request, res: Response) => {
    res.json({
      status: "ok",
      service: "twiggy-genie-mcp-server",
      endpoint: "/mcp",
      timestamp: new Date().toISOString(),
    });
  });

  const requireBearerAuth = createBearerAuthMiddleware({
    commerceApiBaseUrl: options.commerceApiBaseUrl,
    requestTimeoutMs: options.requestTimeoutMs,
    fetchImpl: options.fetchImpl,
  });

  // Stateless Streamable HTTP MCP endpoint: every request authenticates and runs
  // in an isolated per-user McpServer + Transport bound solely to that caller's token.
  app.post("/mcp", requireBearerAuth, async (req: Request, res: Response) => {
    const auth = req.mcpAuth;
    if (!auth) {
      res.status(401).json({
        jsonrpc: "2.0",
        error: { code: -32001, message: "Unauthorized" },
        id: null,
      });
      return;
    }

    const server = createTwiggyMcpServer(auth.apiClient);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    res.on("close", () => {
      void transport.close();
      void server.close();
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error(
        "MCP request error:",
        err instanceof Error ? err.message : "Unknown error"
      );
      if (!res.headersSent) {
        res.status(500).json({
          jsonrpc: "2.0",
          error: {
            code: -32603,
            message: "Internal MCP server error",
          },
          id: null,
        });
      }
    }
  });

  const handleMethodNotAllowed = (_req: Request, res: Response) => {
    res.status(405).json({
      jsonrpc: "2.0",
      error: {
        code: -32000,
        message: "Method not allowed. Use POST /mcp in stateless Streamable HTTP mode.",
      },
      id: null,
    });
  };

  app.get("/mcp", requireBearerAuth, handleMethodNotAllowed);
  app.delete("/mcp", requireBearerAuth, handleMethodNotAllowed);

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Endpoint not found",
      },
    });
  });

  return app;
}
