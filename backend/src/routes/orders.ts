import { RequestHandler, Router } from "express";
import { z } from "zod";
import type { DbPool } from "../db/types";
import {
  validateBody,
  validateParams,
  validateQuery,
} from "../middleware/validate";
import {
  PreviewOptions,
  cancelOrder,
  getOrderById,
  listOrders,
  placeOrder,
  previewOrder,
  simulateOrderStatus,
} from "../services/orderService";
import { asyncHandler } from "../utils/asyncHandler";
import { ORDER_STATUSES } from "../utils/diet";

const previewSchema = z.object({
  addressId: z.string().uuid(),
});

const placeOrderSchema = z.object({
  confirmationId: z.string().trim().min(1).max(256),
});

const orderIdParamsSchema = z.object({
  orderId: z.string().uuid(),
});

const listOrdersQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  offset: z.coerce.number().int().min(0).default(0),
});

const simulateStatusSchema = z
  .object({
    status: z.enum(ORDER_STATUSES).optional(),
  })
  .default({});

export function createOrdersRouter(
  db: DbPool,
  requireAuth: RequestHandler,
  previewOptions: PreviewOptions
): Router {
  const router = Router();
  router.use(requireAuth);

  router.post(
    "/preview",
    validateBody(previewSchema),
    asyncHandler(async (req, res) => {
      const preview = await previewOrder(
        db,
        req.user!.id,
        req.body.addressId,
        previewOptions
      );
      res.json(preview);
    })
  );

  router.post(
    "/",
    validateBody(placeOrderSchema),
    asyncHandler(async (req, res) => {
      const order = await placeOrder(db, req.user!.id, req.body.confirmationId);
      res.status(201).json(order);
    })
  );

  router.get(
    "/",
    validateQuery(listOrdersQuerySchema),
    asyncHandler(async (req, res) => {
      const q = req.query as unknown as z.infer<typeof listOrdersQuerySchema>;
      const result = await listOrders(db, req.user!.id, {
        status: q.status,
        limit: q.limit,
        offset: q.offset,
      });
      res.json({
        orders: result.orders,
        pagination: {
          total: result.total,
          limit: q.limit,
          offset: q.offset,
        },
      });
    })
  );

  router.get(
    "/:orderId",
    validateParams(orderIdParamsSchema),
    asyncHandler(async (req, res) => {
      const order = await getOrderById(db, req.user!.id, req.params.orderId);
      res.json(order);
    })
  );

  router.post(
    "/:orderId/cancel",
    validateParams(orderIdParamsSchema),
    asyncHandler(async (req, res) => {
      const order = await cancelOrder(db, req.user!.id, req.params.orderId);
      res.json(order);
    })
  );

  router.post(
    "/:orderId/simulate",
    validateParams(orderIdParamsSchema),
    validateBody(simulateStatusSchema),
    asyncHandler(async (req, res) => {
      const order = await simulateOrderStatus(
        db,
        req.user!.id,
        req.params.orderId,
        req.body?.status
      );
      res.json(order);
    })
  );

  return router;
}
