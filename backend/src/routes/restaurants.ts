import { Router } from "express";
import { z } from "zod";
import type { DbPool } from "../db/types";
import { validateParams, validateQuery } from "../middleware/validate";
import {
  getRestaurantById,
  getRestaurantMenu,
  searchRestaurants,
} from "../services/catalogService";
import { asyncHandler } from "../utils/asyncHandler";
import {
  ALLERGEN_CODES,
  AllergenCode,
  CHALLENGE_DIETS,
  DISH_VEG_TYPES,
  isAllergenCode,
} from "../utils/diet";

function parseAllergenParam(value: unknown): AllergenCode[] | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  const rawItems = Array.isArray(value) ? value : [value];
  const parsed: string[] = [];
  for (const entry of rawItems) {
    if (typeof entry !== "string") continue;
    for (const part of entry.split(",")) {
      const code = part.trim().toLowerCase();
      if (code.length > 0) parsed.push(code);
    }
  }
  return parsed as AllergenCode[];
}

const allergenListSchema = z
  .union([z.string(), z.array(z.string())])
  .optional()
  .transform(parseAllergenParam)
  .refine(
    (codes) => codes === undefined || codes.every((c) => isAllergenCode(c)),
    {
      message: `Allergens must be one or more of: ${ALLERGEN_CODES.join(", ")}`,
    }
  );

const booleanQuerySchema = z
  .enum(["true", "false"])
  .transform((v) => v === "true")
  .optional();

const restaurantSearchQuerySchema = z.object({
  city: z.string().trim().min(1).max(100).optional(),
  cuisine: z.string().trim().min(1).max(100).optional(),
  q: z.string().trim().min(1).max(200).optional(),
  search: z.string().trim().min(1).max(200).optional(),
  diet: z.enum(CHALLENGE_DIETS).optional(),
  allergens: allergenListSchema,
  excludeAllergens: allergenListSchema,
  minRating: z.coerce.number().finite().min(0).max(5).optional(),
  rating: z.coerce.number().finite().min(0).max(5).optional(),
  priceBand: z.coerce.number().int().min(1).max(4).optional(),
  minPriceBand: z.coerce.number().int().min(1).max(4).optional(),
  maxPriceBand: z.coerce.number().int().min(1).max(4).optional(),
  maxPrice: z.coerce.number().finite().min(0).max(100_000).optional(),
  isOpen: booleanQuerySchema,
  sortBy: z.enum(["rating", "name", "price_band"]).optional(),
  limit: z.coerce.number().int().min(1).max(120).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

const restaurantIdParamsSchema = z.object({
  restaurantId: z.string().trim().min(1).max(64),
});

const menuQuerySchema = z.object({
  diet: z.enum(CHALLENGE_DIETS).optional(),
  vegType: z.enum(DISH_VEG_TYPES).optional(),
  jainFriendly: booleanQuerySchema,
  allergens: allergenListSchema,
  excludeAllergens: allergenListSchema,
  minPrice: z.coerce.number().finite().min(0).max(100_000).optional(),
  maxPrice: z.coerce.number().finite().min(0).max(100_000).optional(),
  maxSpice: z.coerce.number().int().min(0).max(10).optional(),
  maxPrepMinutes: z.coerce.number().int().min(0).max(300).optional(),
  q: z.string().trim().min(1).max(200).optional(),
  sortBy: z.enum(["price", "rating", "prep_minutes", "name"]).optional(),
});

export function createRestaurantsRouter(db: DbPool): Router {
  const router = Router();

  router.get(
    "/",
    validateQuery(restaurantSearchQuerySchema),
    asyncHandler(async (req, res) => {
      const q = req.query as unknown as z.infer<typeof restaurantSearchQuerySchema>;
      const mergedAllergens = Array.from(
        new Set([...(q.excludeAllergens ?? []), ...(q.allergens ?? [])])
      );

      const result = await searchRestaurants(db, {
        city: q.city,
        cuisine: q.cuisine,
        q: q.q ?? q.search,
        diet: q.diet,
        excludeAllergens: mergedAllergens.length > 0 ? mergedAllergens : undefined,
        minRating: q.minRating ?? q.rating,
        priceBand: q.priceBand,
        minPriceBand: q.minPriceBand,
        maxPriceBand: q.maxPriceBand,
        maxPrice: q.maxPrice,
        isOpen: q.isOpen,
        sortBy: q.sortBy,
        limit: q.limit,
        offset: q.offset,
      });

      res.json({
        restaurants: result.restaurants,
        pagination: {
          total: result.total,
          limit: q.limit,
          offset: q.offset,
        },
      });
    })
  );

  router.get(
    "/:restaurantId",
    validateParams(restaurantIdParamsSchema),
    asyncHandler(async (req, res) => {
      const restaurant = await getRestaurantById(db, req.params.restaurantId);
      res.json(restaurant);
    })
  );

  router.get(
    "/:restaurantId/menu",
    validateParams(restaurantIdParamsSchema),
    validateQuery(menuQuerySchema),
    asyncHandler(async (req, res) => {
      const q = req.query as unknown as z.infer<typeof menuQuerySchema>;
      const mergedAllergens = Array.from(
        new Set([...(q.excludeAllergens ?? []), ...(q.allergens ?? [])])
      );

      const result = await getRestaurantMenu(db, req.params.restaurantId, {
        diet: q.diet,
        vegType: q.vegType,
        jainFriendly: q.jainFriendly,
        excludeAllergens: mergedAllergens.length > 0 ? mergedAllergens : undefined,
        minPrice: q.minPrice,
        maxPrice: q.maxPrice,
        maxSpice: q.maxSpice,
        maxPrepMinutes: q.maxPrepMinutes,
        q: q.q,
        sortBy: q.sortBy,
      });

      res.json(result);
    })
  );

  return router;
}
