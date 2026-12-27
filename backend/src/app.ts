import cors from "cors";
import express, { Express } from "express";
import helmet from "helmet";
import type { DbPool } from "./db/types";
import { createAuthMiddleware } from "./middleware/auth";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler";
import { createAddressesRouter } from "./routes/addresses";
import { createAuthRouter } from "./routes/auth";
import { createCartRouter } from "./routes/cart";
import { createHealthRouter } from "./routes/health";
import { createOrdersRouter } from "./routes/orders";
import { createProfileRouter } from "./routes/profile";
import { createRestaurantsRouter } from "./routes/restaurants";
import { createChatRouter } from "./routes/chat";


export interface CreateAppOptions {
  tokenTtlSeconds?: number;
  confirmationTtlSeconds?: number;
  doubleConfirmThresholdInr?: number;
  corsOrigin?: string;
}

export function createApp(db: DbPool, options: CreateAppOptions = {}): Express {
  const tokenTtlSeconds = options.tokenTtlSeconds ?? 60 * 60 * 24 * 7;
  const confirmationTtlSeconds = options.confirmationTtlSeconds ?? 60 * 10;
  const doubleConfirmThresholdInr = options.doubleConfirmThresholdInr ?? 2000;
  const corsOrigin = options.corsOrigin ?? "*";

  const app = express();

  app.use(helmet());
  app.use(
    cors({
      origin: corsOrigin === "*" ? true : corsOrigin.split(",").map((s) => s.trim()),
      credentials: corsOrigin !== "*",
    })
  );
  app.use(express.json({ limit: "256kb" }));

  const requireAuth = createAuthMiddleware(db);

  app.use("/api/health", createHealthRouter(db));
  app.use("/api/auth", createAuthRouter(db, requireAuth, tokenTtlSeconds));
  app.use("/api/profile", createProfileRouter(db, requireAuth));
  app.use("/api/addresses", createAddressesRouter(db, requireAuth));
  app.use("/api/restaurants", createRestaurantsRouter(db));
  app.use("/api/cart", createCartRouter(db, requireAuth));
  app.use(
    "/api/orders",
    createOrdersRouter(db, requireAuth, {
      confirmationTtlSeconds,
      doubleConfirmThresholdInr,
    })
  );

  app.use("/api/chat", createChatRouter(db, requireAuth));


  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
