import { RequestHandler, Router } from "express";
import { z } from "zod";
import type { DbPool } from "../db/types";
import { validateBody, validateParams } from "../middleware/validate";
import {
  addCartItem,
  clearCart,
  getCart,
  removeCartItem,
  updateCartItemQuantity,
} from "../services/cartService";
import { asyncHandler } from "../utils/asyncHandler";

const addItemSchema = z.object({
  dishId: z.string().trim().min(1).max(64),
  quantity: z.number().int().min(1).max(50).default(1),
  replaceCart: z.boolean().optional(),
});

const updateItemSchema = z.object({
  quantity: z.number().int().min(0).max(50),
});

const dishIdParamsSchema = z.object({
  dishId: z.string().trim().min(1).max(64),
});

export function createCartRouter(
  db: DbPool,
  requireAuth: RequestHandler
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const cart = await getCart(db, req.user!.id);
      res.json(cart);
    })
  );

  router.post(
    "/items",
    validateBody(addItemSchema),
    asyncHandler(async (req, res) => {
      const cart = await addCartItem(db, req.user!.id, req.body);
      res.status(201).json(cart);
    })
  );

  const handleUpdate = asyncHandler(async (req, res) => {
    const cart = await updateCartItemQuantity(
      db,
      req.user!.id,
      req.params.dishId,
      req.body.quantity
    );
    res.json(cart);
  });

  router.patch(
    "/items/:dishId",
    validateParams(dishIdParamsSchema),
    validateBody(updateItemSchema),
    handleUpdate
  );
  router.put(
    "/items/:dishId",
    validateParams(dishIdParamsSchema),
    validateBody(updateItemSchema),
    handleUpdate
  );

  router.delete(
    "/items/:dishId",
    validateParams(dishIdParamsSchema),
    asyncHandler(async (req, res) => {
      const cart = await removeCartItem(db, req.user!.id, req.params.dishId);
      res.json(cart);
    })
  );

  router.delete(
    "/",
    asyncHandler(async (req, res) => {
      const cart = await clearCart(db, req.user!.id);
      res.json(cart);
    })
  );

  return router;
}
