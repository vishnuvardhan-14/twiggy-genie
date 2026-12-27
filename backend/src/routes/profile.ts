import { RequestHandler, Router } from "express";
import { z } from "zod";
import type { DbPool } from "../db/types";
import { validateBody } from "../middleware/validate";
import {
  getUserProfile,
  replaceUserAllergens,
  updateUserProfile,
} from "../services/profileService";
import { asyncHandler } from "../utils/asyncHandler";
import { ALLERGEN_CODES, CHALLENGE_DIETS } from "../utils/diet";

const updateProfileSchema = z
  .object({
    diet: z.enum(CHALLENGE_DIETS).optional(),
    city: z.string().trim().min(1).max(100).optional(),
    budgetInr: z.number().finite().min(0).max(1_000_000).optional(),
    allergens: z.array(z.enum(ALLERGEN_CODES)).max(ALLERGEN_CODES.length).optional(),
  })
  .refine(
    (data) =>
      data.diet !== undefined ||
      data.city !== undefined ||
      data.budgetInr !== undefined ||
      data.allergens !== undefined,
    { message: "At least one profile field must be provided" }
  );

const allergensSchema = z.object({
  allergens: z.array(z.enum(ALLERGEN_CODES)).max(ALLERGEN_CODES.length),
});

export function createProfileRouter(
  db: DbPool,
  requireAuth: RequestHandler
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const profile = await getUserProfile(db, req.user!.id);
      res.json(profile);
    })
  );

  const handleUpdate = asyncHandler(async (req, res) => {
    const profile = await updateUserProfile(db, req.user!.id, req.body);
    res.json(profile);
  });

  router.put("/", validateBody(updateProfileSchema), handleUpdate);
  router.patch("/", validateBody(updateProfileSchema), handleUpdate);

  router.put(
    "/allergens",
    validateBody(allergensSchema),
    asyncHandler(async (req, res) => {
      const allergens = await replaceUserAllergens(
        db,
        req.user!.id,
        req.body.allergens
      );
      res.json({ allergens });
    })
  );

  return router;
}
