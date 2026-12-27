import { createMcpApp } from "./app";
import { loadConfig } from "./config/env";

function main(): void {
  const config = loadConfig();

  const app = createMcpApp({
    commerceApiBaseUrl: config.commerceApiBaseUrl,
    requestTimeoutMs: config.requestTimeoutMs,
    corsOrigin: config.corsOrigin,
  });

  const server = app.listen(config.port, () => {
    console.log(
      `Twiggy Genie MCP server listening on http://localhost:${config.port}/mcp (${config.nodeEnv})`
    );
    console.log(`Connected to Commerce API at ${config.commerceApiBaseUrl}`);
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down MCP server...`);
    server.close(() => {
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

main();
