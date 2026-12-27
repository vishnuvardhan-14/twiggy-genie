import { RequestHandler, Router } from "express";
import { z } from "zod";
import type { DbPool } from "../db/types";
import { validateBody, validateParams } from "../middleware/validate";
import {
  createAddress,
  deleteAddress,
  listAddresses,
  updateAddress,
} from "../services/profileService";
import { asyncHandler } from "../utils/asyncHandler";

const addressIdParamsSchema = z.object({
  addressId: z.string().uuid(),
});

const createAddressSchema = z.object({
  label: z.string().trim().max(100).nullable().optional(),
  line1: z.string().trim().min(1).max(255),
  line2: z.string().trim().max(255).nullable().optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().max(100).nullable().optional(),
  postalCode: z.string().trim().max(20).nullable().optional(),
  latitude: z.number().finite().min(-90).max(90).nullable().optional(),
  longitude: z.number().finite().min(-180).max(180).nullable().optional(),
});

const updateAddressSchema = z
  .object({
    label: z.string().trim().max(100).nullable().optional(),
    line1: z.string().trim().min(1).max(255).optional(),
    line2: z.string().trim().max(255).nullable().optional(),
    city: z.string().trim().min(1).max(100).optional(),
    state: z.string().trim().max(100).nullable().optional(),
    postalCode: z.string().trim().max(20).nullable().optional(),
    latitude: z.number().finite().min(-90).max(90).nullable().optional(),
    longitude: z.number().finite().min(-180).max(180).nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: "At least one address field must be provided",
  });

export function createAddressesRouter(
  db: DbPool,
  requireAuth: RequestHandler
): Router {
  const router = Router();
  router.use(requireAuth);

  router.get(
    "/",
    asyncHandler(async (req, res) => {
      const addresses = await listAddresses(db, req.user!.id);
      res.json({ addresses });
    })
  );

  router.post(
    "/",
    validateBody(createAddressSchema),
    asyncHandler(async (req, res) => {
      const address = await createAddress(db, req.user!.id, req.body);
      res.status(201).json(address);
    })
  );

  const handleUpdate = asyncHandler(async (req, res) => {
    const address = await updateAddress(
      db,
      req.user!.id,
      req.params.addressId,
      req.body
    );
    res.json(address);
  });

  router.patch(
    "/:addressId",
    validateParams(addressIdParamsSchema),
    validateBody(updateAddressSchema),
    handleUpdate
  );
  router.put(
    "/:addressId",
    validateParams(addressIdParamsSchema),
    validateBody(updateAddressSchema),
    handleUpdate
  );

  router.delete(
    "/:addressId",
    validateParams(addressIdParamsSchema),
    asyncHandler(async (req, res) => {
      await deleteAddress(db, req.user!.id, req.params.addressId);
      res.status(204).send();
    })
  );

  return router;
}
