/**
 * Read-only verification script against the configured Supabase DATABASE_URL.
 * Does NOT insert, update, delete, alter, or drop any database objects or rows.
 * Never prints DATABASE_URL or secrets.
 */
import request from "supertest";
import { createApp } from "../src/app";
import { loadConfig } from "../src/config/env";
import { createPool } from "../src/db/pool";

async function main(): Promise<void> {
  const config = loadConfig();
  const db = createPool(config.databaseUrl);
  const app = createApp(db);

  try {
    const health = await request(app).get("/api/health");
    console.log("GET /api/health:", health.status, health.body);
    if (health.status !== 200) throw new Error("Health check failed");

    const counts = await db.query<{
      tables: string;
      restaurants: string;
      dishes: string;
      dish_allergens: string;
    }>(`
      SELECT
        (SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public') AS tables,
        (SELECT COUNT(*) FROM restaurants) AS restaurants,
        (SELECT COUNT(*) FROM dishes) AS dishes,
        (SELECT COUNT(*) FROM dish_allergens) AS dish_allergens
    `);
    console.log("Live DB counts:", counts.rows[0]);

    const restaurants = await request(app)
      .get("/api/restaurants")
      .query({ city: "Bengaluru", diet: "veg", excludeAllergens: "peanut", limit: 5 });
    console.log(
      "GET /api/restaurants (Bengaluru veg, no peanut):",
      restaurants.status,
      "total=",
      restaurants.body.pagination?.total
    );

    const menu = await request(app).get("/api/restaurants/R001/menu");
    console.log(
      "GET /api/restaurants/R001/menu:",
      menu.status,
      "restaurant=",
      menu.body.restaurant?.name,
      "dishes=",
      menu.body.dishes?.length
    );
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error("Live verification failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
