import type { DbPool, QueryRunner } from "../db/types";
import { withTransaction } from "../db/pool";
import {
  computeCartFingerprint,
  generateOpaqueToken,
  sha256Buffer,
} from "../utils/crypto";
import {
  AllergenCode,
  ChallengeDiet,
  DishVegType,
  OrderStatus,
  getAllowedNextStatuses,
  getDefaultNextStatus,
  isDishCompatibleWithDiet,
} from "../utils/diet";
import { EtaEstimate, estimateDeliveryEta } from "../utils/geo";
import { AppError } from "../utils/errors";

export interface PreviewOptions {
  confirmationTtlSeconds: number;
  doubleConfirmThresholdInr: number;
}

export interface OrderPreviewResult {
  confirmationId: string;
  expiresAt: string;
  cartId: string;
  cartVersion: number;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    isOpen: boolean;
  };
  address: {
    id: string;
    label: string | null;
    line1: string;
    line2: string | null;
    city: string;
    state: string | null;
    postalCode: string | null;
  };
  items: Array<{
    dishId: string;
    name: string;
    vegType: DishVegType;
    jainFriendly: boolean;
    allergens: AllergenCode[];
    quantity: number;
    unitPriceInr: number;
    lineTotalInr: number;
    prepMinutes: number;
  }>;
  itemCount: number;
  subtotalInr: number;
  totalInr: number;
  eta: EtaEstimate;
  safetyChecks: {
    diet: ChallengeDiet;
    dietOk: boolean;
    dietViolations: Array<{ dishId: string; name: string; vegType: DishVegType; jainFriendly: boolean }>;
    allergenOk: boolean;
    allergenViolations: Array<{ dishId: string; name: string; allergens: AllergenCode[] }>;
    budgetInr: number;
    budgetExceeded: boolean;
    requiresDoubleConfirmation: boolean;
    doubleConfirmThresholdInr: number;
  };
}

export interface OrderItemView {
  dishId: string;
  restaurantId: string;
  dishName: string;
  restaurantName: string;
  quantity: number;
  unitPriceInr: number;
  lineTotalInr: number;
}

export interface OrderView {
  id: string;
  status: OrderStatus;
  allowedNextStatuses: OrderStatus[];
  restaurantId: string;
  restaurantName: string | null;
  addressId: string;
  totalInr: number;
  items: OrderItemView[];
  createdAt: string;
  updatedAt: string;
}

interface OrderRow {
  id: string;
  user_id: string;
  address_id: string;
  restaurant_id: string;
  restaurant_name: string | null;
  status: OrderStatus;
  total_inr: string | number;
  created_at: Date | string;
  updated_at: Date | string;
}

interface OrderItemRow {
  order_id: string;
  dish_id: string;
  restaurant_id: string;
  dish_name_snapshot: string;
  restaurant_name_snapshot: string;
  quantity: number;
  unit_price_inr: string | number;
}

async function hydrateOrders(
  runner: QueryRunner,
  rows: OrderRow[]
): Promise<OrderView[]> {
  if (rows.length === 0) return [];

  const orderIds = rows.map((r) => r.id);
  const itemsRes = await runner.query<OrderItemRow>(
    `SELECT order_id, dish_id, restaurant_id, dish_name_snapshot,
            restaurant_name_snapshot, quantity, unit_price_inr
       FROM order_items
      WHERE order_id = ANY($1::uuid[])
      ORDER BY dish_name_snapshot ASC`,
    [orderIds]
  );

  const itemsByOrder = new Map<string, OrderItemView[]>();
  for (const row of itemsRes.rows) {
    const unitPrice = Number(row.unit_price_inr);
    const quantity = Number(row.quantity);
    const list = itemsByOrder.get(row.order_id) ?? [];
    list.push({
      dishId: row.dish_id,
      restaurantId: row.restaurant_id,
      dishName: row.dish_name_snapshot,
      restaurantName: row.restaurant_name_snapshot,
      quantity,
      unitPriceInr: unitPrice,
      lineTotalInr: unitPrice * quantity,
    });
    itemsByOrder.set(row.order_id, list);
  }

  return rows.map((row) => ({
    id: row.id,
    status: row.status,
    allowedNextStatuses: getAllowedNextStatuses(row.status),
    restaurantId: row.restaurant_id,
    restaurantName: row.restaurant_name ?? itemsByOrder.get(row.id)?.[0]?.restaurantName ?? null,
    addressId: row.address_id,
    totalInr: Number(row.total_inr),
    items: itemsByOrder.get(row.id) ?? [],
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
  }));
}

export async function previewOrder(
  db: DbPool,
  userId: string,
  addressId: string,
  options: PreviewOptions
): Promise<OrderPreviewResult> {
  return withTransaction(db, async (client) => {
    const cartRes = await client.query<{
      id: string;
      restaurant_id: string | null;
      version: string | number;
      status: string;
    }>(
      `SELECT id, restaurant_id, version, status
         FROM carts
        WHERE user_id = $1 AND status = 'active'
        FOR UPDATE`,
      [userId]
    );
    const cart = cartRes.rows[0];
    if (!cart || !cart.restaurant_id) {
      throw new AppError(400, "CART_EMPTY", "Your active cart is empty");
    }

    const addressRes = await client.query<{
      id: string;
      label: string | null;
      line1: string;
      line2: string | null;
      city: string;
      state: string | null;
      postal_code: string | null;
      latitude: string | number | null;
      longitude: string | number | null;
    }>(
      `SELECT id, label, line1, line2, city, state, postal_code, latitude, longitude
         FROM addresses
        WHERE id = $1 AND user_id = $2`,
      [addressId, userId]
    );
    const address = addressRes.rows[0];
    if (!address) {
      throw new AppError(404, "ADDRESS_NOT_FOUND", "Selected delivery address was not found");
    }

    const restaurantRes = await client.query<{
      id: string;
      name: string;
      city: string;
      cuisine: string;
      lat: string | number;
      lng: string | number;
      is_open: boolean;
    }>(
      `SELECT id, name, city, cuisine, lat, lng, is_open
         FROM restaurants
        WHERE id = $1
        FOR UPDATE`,
      [cart.restaurant_id]
    );
    const restaurant = restaurantRes.rows[0];
    if (!restaurant) {
      throw new AppError(404, "RESTAURANT_NOT_FOUND", "Cart restaurant no longer exists");
    }
    if (!restaurant.is_open) {
      throw new AppError(
        409,
        "RESTAURANT_CLOSED",
        `${restaurant.name} is currently closed and cannot accept orders`
      );
    }

    const itemsRes = await client.query<{
      dish_id: string;
      restaurant_id: string;
      quantity: number;
      name: string;
      veg_type: DishVegType;
      jain_friendly: boolean;
      price: number | string;
      prep_minutes: number;
      allergens: AllergenCode[] | null;
    }>(
      `SELECT ci.dish_id,
              ci.restaurant_id,
              ci.quantity,
              d.name,
              d.veg_type,
              d.jain_friendly,
              d.price,
              d.prep_minutes,
              COALESCE(
                ARRAY_AGG(da.allergen_code ORDER BY da.allergen_code)
                  FILTER (WHERE da.allergen_code IS NOT NULL),
                ARRAY[]::text[]
              ) AS allergens
         FROM cart_items ci
         JOIN dishes d ON d.id = ci.dish_id
         LEFT JOIN dish_allergens da ON da.dish_id = d.id
        WHERE ci.cart_id = $1
        GROUP BY ci.dish_id, ci.restaurant_id, ci.quantity, d.name, d.veg_type,
                 d.jain_friendly, d.price, d.prep_minutes
        ORDER BY d.name ASC`,
      [cart.id]
    );

    if (itemsRes.rows.length === 0) {
      throw new AppError(400, "CART_EMPTY", "Your active cart is empty");
    }

    const items = itemsRes.rows.map((row) => {
      const unitPriceInr = Number(row.price);
      const quantity = Number(row.quantity);
      return {
        dishId: row.dish_id,
        name: row.name,
        vegType: row.veg_type,
        jainFriendly: row.jain_friendly,
        allergens: Array.isArray(row.allergens) ? row.allergens : [],
        quantity,
        unitPriceInr,
        lineTotalInr: unitPriceInr * quantity,
        prepMinutes: Number(row.prep_minutes),
      };
    });

    const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
    const subtotalInr = items.reduce((sum, item) => sum + item.lineTotalInr, 0);
    const totalInr = subtotalInr;

    const eta = estimateDeliveryEta(
      items.map((i) => i.prepMinutes),
      { lat: Number(restaurant.lat), lng: Number(restaurant.lng) },
      address.latitude !== null && address.longitude !== null
        ? { lat: Number(address.latitude), lng: Number(address.longitude) }
        : null
    );

    // Profile safety checks (non-mutating read).
    const profileRes = await client.query<{
      diet: ChallengeDiet;
      budget_inr: string | number;
    }>(
      `SELECT diet, budget_inr FROM user_profiles WHERE user_id = $1`,
      [userId]
    );
    const profile = profileRes.rows[0];
    const diet: ChallengeDiet = profile?.diet ?? "veg";
    const budgetInr = profile ? Number(profile.budget_inr) : 500;

    const userAllergenRes = await client.query<{ allergen_code: AllergenCode }>(
      `SELECT allergen_code FROM user_allergens WHERE user_id = $1`,
      [userId]
    );
    const userAllergens = new Set<AllergenCode>(
      userAllergenRes.rows.map((r) => r.allergen_code)
    );

    const dietViolations = items
      .filter((item) => !isDishCompatibleWithDiet(diet, item.vegType, item.jainFriendly))
      .map((item) => ({
        dishId: item.dishId,
        name: item.name,
        vegType: item.vegType,
        jainFriendly: item.jainFriendly,
      }));

    const allergenViolations = items
      .map((item) => ({
        dishId: item.dishId,
        name: item.name,
        allergens: item.allergens.filter((a) => userAllergens.has(a)),
      }))
      .filter((entry) => entry.allergens.length > 0);

    const fingerprint = computeCartFingerprint(
      restaurant.id,
      items.map((i) => ({
        dishId: i.dishId,
        quantity: i.quantity,
        unitPriceInr: i.unitPriceInr,
      }))
    );

    await client.query(
      `UPDATE carts
          SET content_fingerprint = $2,
              updated_at = now()
        WHERE id = $1`,
      [cart.id, fingerprint]
    );

    const confirmationId = generateOpaqueToken("cfg", 24);
    const confirmationIdHash = sha256Buffer(confirmationId);
    const cartVersion = Number(cart.version);

    const cartSnapshot = {
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      addressId: address.id,
      items: items.map((i) => ({
        dishId: i.dishId,
        name: i.name,
        quantity: i.quantity,
        unitPriceInr: i.unitPriceInr,
        lineTotalInr: i.lineTotalInr,
      })),
      subtotalInr,
      totalInr,
      etaMinutes: eta.etaMinutes,
    };

    const confirmRes = await client.query<{ expires_at: Date | string }>(
      `INSERT INTO order_confirmations (
         confirmation_id_hash,
         user_id,
         address_id,
         cart_id,
         restaurant_id,
         cart_version,
         cart_fingerprint,
         cart_snapshot,
         expires_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6, $7, $8::jsonb,
         now() + make_interval(secs => $9)
       )
       RETURNING expires_at`,
      [
        confirmationIdHash,
        userId,
        address.id,
        cart.id,
        restaurant.id,
        cartVersion,
        fingerprint,
        JSON.stringify(cartSnapshot),
        options.confirmationTtlSeconds,
      ]
    );

    return {
      confirmationId,
      expiresAt: new Date(confirmRes.rows[0].expires_at).toISOString(),
      cartId: cart.id,
      cartVersion,
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        city: restaurant.city,
        cuisine: restaurant.cuisine,
        isOpen: restaurant.is_open,
      },
      address: {
        id: address.id,
        label: address.label,
        line1: address.line1,
        line2: address.line2,
        city: address.city,
        state: address.state,
        postalCode: address.postal_code,
      },
      items,
      itemCount,
      subtotalInr,
      totalInr,
      eta,
      safetyChecks: {
        diet,
        dietOk: dietViolations.length === 0,
        dietViolations,
        allergenOk: allergenViolations.length === 0,
        allergenViolations,
        budgetInr,
        budgetExceeded: totalInr > budgetInr,
        requiresDoubleConfirmation: totalInr > options.doubleConfirmThresholdInr,
        doubleConfirmThresholdInr: options.doubleConfirmThresholdInr,
      },
    };
  });
}

export async function placeOrder(
  db: DbPool,
  userId: string,
  confirmationId: string
): Promise<OrderView> {
  const confirmationIdHash = sha256Buffer(confirmationId.trim());

  return withTransaction(db, async (client) => {
    await client.query(`CALL place_order($1::uuid, $2::bytea)`, [
      userId,
      confirmationIdHash,
    ]);

    const orderRefRes = await client.query<{ order_id: string }>(
      `SELECT order_id
         FROM order_confirmations
        WHERE user_id = $1 AND confirmation_id_hash = $2`,
      [userId, confirmationIdHash]
    );
    const orderId = orderRefRes.rows[0]?.order_id;
    if (!orderId) {
      throw new AppError(500, "ORDER_NOT_CREATED", "Order was not created");
    }

    const orderRes = await client.query<OrderRow>(
      `SELECT o.id, o.user_id, o.address_id, o.restaurant_id,
              r.name AS restaurant_name, o.status, o.total_inr,
              o.created_at, o.updated_at
         FROM orders o
         JOIN restaurants r ON r.id = o.restaurant_id
        WHERE o.id = $1 AND o.user_id = $2`,
      [orderId, userId]
    );
    const hydrated = await hydrateOrders(client, orderRes.rows);
    return hydrated[0];
  });
}

export async function listOrders(
  db: DbPool,
  userId: string,
  filters: { status?: OrderStatus; limit: number; offset: number }
): Promise<{ orders: OrderView[]; total: number }> {
  const params: unknown[] = [userId];
  const where: string[] = ["o.user_id = $1"];

  if (filters.status) {
    params.push(filters.status);
    where.push(`o.status = $${params.length}::order_status`);
  }

  const whereSql = where.join(" AND ");
  const countRes = await db.query<{ total: string | number }>(
    `SELECT COUNT(*)::int AS total FROM orders o WHERE ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.total ?? 0);

  const listParams = [...params, filters.limit, filters.offset];
  const listRes = await db.query<OrderRow>(
    `SELECT o.id, o.user_id, o.address_id, o.restaurant_id,
            r.name AS restaurant_name, o.status, o.total_inr,
            o.created_at, o.updated_at
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
      WHERE ${whereSql}
      ORDER BY o.created_at DESC
      LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  const orders = await hydrateOrders(db, listRes.rows);
  return { orders, total };
}

export async function getOrderById(
  db: DbPool,
  userId: string,
  orderId: string
): Promise<OrderView> {
  const orderRes = await db.query<OrderRow>(
    `SELECT o.id, o.user_id, o.address_id, o.restaurant_id,
            r.name AS restaurant_name, o.status, o.total_inr,
            o.created_at, o.updated_at
       FROM orders o
       JOIN restaurants r ON r.id = o.restaurant_id
      WHERE o.id = $1 AND o.user_id = $2`,
    [orderId, userId]
  );
  if (orderRes.rows.length === 0) {
    throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");
  }
  const hydrated = await hydrateOrders(db, orderRes.rows);
  return hydrated[0];
}

export async function cancelOrder(
  db: DbPool,
  userId: string,
  orderId: string
): Promise<OrderView> {
  return withTransaction(db, async (client) => {
    const existing = await client.query<{ id: string; status: OrderStatus }>(
      `SELECT id, status FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [orderId, userId]
    );
    if (existing.rows.length === 0) {
      throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");
    }

    await client.query(
      `UPDATE orders
          SET status = 'CANCELLED'::order_status,
              updated_at = now()
        WHERE id = $1 AND user_id = $2`,
      [orderId, userId]
    );

    const updatedRes = await client.query<OrderRow>(
      `SELECT o.id, o.user_id, o.address_id, o.restaurant_id,
              r.name AS restaurant_name, o.status, o.total_inr,
              o.created_at, o.updated_at
         FROM orders o
         JOIN restaurants r ON r.id = o.restaurant_id
        WHERE o.id = $1 AND o.user_id = $2`,
      [orderId, userId]
    );
    const hydrated = await hydrateOrders(client, updatedRes.rows);
    return hydrated[0];
  });
}

export async function simulateOrderStatus(
  db: DbPool,
  userId: string,
  orderId: string,
  requestedStatus?: OrderStatus
): Promise<OrderView> {
  return withTransaction(db, async (client) => {
    const existing = await client.query<{ id: string; status: OrderStatus }>(
      `SELECT id, status FROM orders WHERE id = $1 AND user_id = $2 FOR UPDATE`,
      [orderId, userId]
    );
    const current = existing.rows[0];
    if (!current) {
      throw new AppError(404, "ORDER_NOT_FOUND", "Order not found");
    }

    const nextStatus = requestedStatus ?? getDefaultNextStatus(current.status);
    if (!nextStatus) {
      throw new AppError(
        409,
        "ORDER_TERMINAL",
        `Order is already in terminal status ${current.status}`
      );
    }

    await client.query(
      `UPDATE orders
          SET status = $3::order_status,
              updated_at = now()
        WHERE id = $1 AND user_id = $2`,
      [orderId, userId, nextStatus]
    );

    const updatedRes = await client.query<OrderRow>(
      `SELECT o.id, o.user_id, o.address_id, o.restaurant_id,
              r.name AS restaurant_name, o.status, o.total_inr,
              o.created_at, o.updated_at
         FROM orders o
         JOIN restaurants r ON r.id = o.restaurant_id
        WHERE o.id = $1 AND o.user_id = $2`,
      [orderId, userId]
    );
    const hydrated = await hydrateOrders(client, updatedRes.rows);
    return hydrated[0];
  });
}
