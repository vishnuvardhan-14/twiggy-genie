import { Pool, PoolConfig } from "pg";
import type { DbPool, QueryRunner } from "./types";

function shouldUseSsl(connectionString: string): boolean {
  try {
    const url = new URL(connectionString);
    const sslMode = url.searchParams.get("sslmode")?.toLowerCase();
    if (sslMode === "disable") return false;
    if (sslMode === "require" || sslMode === "verify-full" || sslMode === "verify-ca") {
      return true;
    }
    const host = url.hostname.toLowerCase();
    return host !== "localhost" && host !== "127.0.0.1" && host !== "::1";
  } catch {
    return true;
  }
}

function normalizeConnectionString(connectionString: string): string {
  try {
    const url = new URL(connectionString);
    // Avoid pg SSL option conflicts when we explicitly configure the ssl object.
    url.searchParams.delete("sslmode");
    return url.toString();
  } catch {
    return connectionString;
  }
}

export function createPool(databaseUrl: string): DbPool {
  const useSsl = shouldUseSsl(databaseUrl);
  const config: PoolConfig = {
    connectionString: useSsl ? normalizeConnectionString(databaseUrl) : databaseUrl,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  };

  const pool = new Pool(config);

  pool.on("error", (err) => {
    // Log message only — never dump connection strings or env values.
    console.error("Unexpected PostgreSQL pool error:", err.message);
  });

  return pool;
}

export async function withTransaction<T>(
  db: DbPool,
  fn: (client: QueryRunner) => Promise<T>
): Promise<T> {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Preserve original error if rollback fails.
    }
    throw err;
  } finally {
    client.release();
  }
}
