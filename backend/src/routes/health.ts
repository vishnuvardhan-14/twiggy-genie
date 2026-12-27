import { Router } from "express";
import type { DbPool } from "../db/types";
import { asyncHandler } from "../utils/asyncHandler";

export function createHealthRouter(db: DbPool): Router {
  const router = Router();

  router.get(
    "/",
    asyncHandler(async (_req, res) => {
      await db.query("SELECT 1 AS ok");
      res.json({
        status: "ok",
        service: "twiggy-genie-backend",
        database: "connected",
        timestamp: new Date().toISOString(),
      });
    })
  );

  return router;
}
