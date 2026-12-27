import { RequestHandler, Router } from "express";
import { z } from "zod";
import type { DbPool } from "../db/types";
import { validateBody } from "../middleware/validate";
import { loginUser, logoutToken, signupUser } from "../services/authService";
import { getUserProfile } from "../services/profileService";
import { asyncHandler } from "../utils/asyncHandler";
import { ALLERGEN_CODES, CHALLENGE_DIETS } from "../utils/diet";

const signupSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(128),
  diet: z.enum(CHALLENGE_DIETS).optional(),
  city: z.string().trim().min(1).max(100).optional(),
  budgetInr: z.number().finite().min(0).max(1_000_000).optional(),
  allergens: z.array(z.enum(ALLERGEN_CODES)).max(ALLERGEN_CODES.length).optional(),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(255),
  password: z.string().min(1).max(128),
});

export function createAuthRouter(
  db: DbPool,
  requireAuth: RequestHandler,
  tokenTtlSeconds: number
): Router {
  const router = Router();

  router.post(
    "/signup",
    validateBody(signupSchema),
    asyncHandler(async (req, res) => {
      const result = await signupUser(db, req.body, tokenTtlSeconds);
      res.status(201).json(result);
    })
  );

  router.post(
    "/login",
    validateBody(loginSchema),
    asyncHandler(async (req, res) => {
      const result = await loginUser(db, req.body, tokenTtlSeconds);
      res.json(result);
    })
  );

  router.post(
    "/logout",
    requireAuth,
    asyncHandler(async (req, res) => {
      await logoutToken(db, req.user!.tokenHash);
      res.json({ message: "Logged out successfully" });
    })
  );

  router.get(
    "/me",
    requireAuth,
    asyncHandler(async (req, res) => {
      const profile = await getUserProfile(db, req.user!.id);
      res.json({
        user: {
          id: req.user!.id,
          email: req.user!.email,
        },
        profile,
      });
    })
  );

  return router;
}
