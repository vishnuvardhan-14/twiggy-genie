import path from "path";
import dotenv from "dotenv";

// Load root .env.local without ever logging or exposing secret values.
const candidateEnvPaths = [
  path.resolve(__dirname, "../../../.env.local"),
  path.resolve(process.cwd(), "../.env.local"),
  path.resolve(process.cwd(), ".env.local"),
];

for (const envPath of candidateEnvPaths) {
  dotenv.config({ path: envPath, override: false });
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface McpConfig {
  port: number;
  nodeEnv: string;
  commerceApiBaseUrl: string;
  requestTimeoutMs: number;
  corsOrigin: string;
}

export function loadConfig(): McpConfig {
  const rawBaseUrl =
    process.env.COMMERCE_API_URL?.trim() ||
    process.env.BACKEND_API_URL?.trim() ||
    `http://localhost:${parsePositiveInt(process.env.PORT, 4000)}`;

  return {
    port: parsePositiveInt(process.env.MCP_PORT, 4100),
    nodeEnv: process.env.NODE_ENV ?? "development",
    commerceApiBaseUrl: rawBaseUrl.replace(/\/+$/, ""),
    requestTimeoutMs: parsePositiveInt(process.env.MCP_API_TIMEOUT_MS, 10_000),
    corsOrigin: process.env.MCP_CORS_ORIGIN ?? process.env.CORS_ORIGIN ?? "*",
  };
}
