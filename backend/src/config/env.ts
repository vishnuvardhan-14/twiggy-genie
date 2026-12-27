import path from "path";
import dotenv from "dotenv";

// Load root .env.local without ever printing or exposing secret values.
const candidateEnvPaths = [
  path.resolve(__dirname, "../../../.env.local"),
  path.resolve(process.cwd(), "../.env.local"),
  path.resolve(process.cwd(), ".env.local"),
];

for (const envPath of candidateEnvPaths) {
  dotenv.config({ path: envPath, override: true });
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface AppConfig {
  port: number;
  nodeEnv: string;
  databaseUrl: string;
  tokenTtlSeconds: number;
  confirmationTtlSeconds: number;
  doubleConfirmThresholdInr: number;
  corsOrigin: string;
}

export function loadConfig(): AppConfig {
  const databaseUrl = process.env.DATABASE_URL?.trim() ?? "";

  if (!databaseUrl) {
    throw new Error(
      "Missing DATABASE_URL environment variable. Set DATABASE_URL in the root .env.local file."
    );
  }

  return {
    port: parsePositiveInt(process.env.PORT, 4000),
    nodeEnv: process.env.NODE_ENV ?? "development",
    databaseUrl,
    tokenTtlSeconds: parsePositiveInt(
      process.env.API_TOKEN_TTL_SECONDS,
      60 * 60 * 24 * 7 // 7 days
    ),
    confirmationTtlSeconds: parsePositiveInt(
      process.env.CONFIRMATION_TTL_SECONDS,
      60 * 10 // 10 minutes
    ),
    doubleConfirmThresholdInr: parsePositiveInt(
      process.env.DOUBLE_CONFIRM_THRESHOLD_INR,
      2000
    ),
    corsOrigin: process.env.CORS_ORIGIN ?? "*",
  };
}
