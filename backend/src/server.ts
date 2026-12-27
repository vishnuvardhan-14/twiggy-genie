import { createApp } from "./app";
import { loadConfig } from "./config/env";
import { createPool } from "./db/pool";

function main(): void {
  const config = loadConfig();
  console.log(`LLM model: ${process.env.LLM_MODEL || "gpt-4o"}`);
  const db = createPool(config.databaseUrl);

  const app = createApp(db, {
    tokenTtlSeconds: config.tokenTtlSeconds,
    confirmationTtlSeconds: config.confirmationTtlSeconds,
    doubleConfirmThresholdInr: config.doubleConfirmThresholdInr,
    corsOrigin: config.corsOrigin,
  });

  const server = app.listen(config.port, () => {
    console.log(
      `Twiggy Genie Commerce API listening on http://localhost:${config.port} (${config.nodeEnv})`
    );
  });

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      try {
        await db.end();
      } finally {
        process.exit(0);
      }
    });
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main();
