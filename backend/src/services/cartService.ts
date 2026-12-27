import type { DbPool, QueryRunner } from "../db/types";
import { withTransaction } from "../db/pool";
import type { AllergenCode, DishVegType } from "../utils/diet";
import { AppError } from "../utils/errors";

export interface CartItemView {
  dishId: string;
  restaurantId: string;
  name: string;
  vegType: DishVegType;
  jainFriendly: boolean;
  spiceLevel: number;
  unitPriceInr: number;
  prepMinutes: number;
  rating: number | null;
  allergens: AllergenCode[];
  quantity: number;
  lineTotalInr: number;
}

export interface CartRestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  isOpen: boolean;
  openHours: string;
  lat: number;
  lng: number;
}

export interface CartView {
  id: string | null;
  status: "active";
  restaurantId: string | null;
  restaurant: CartRestaurantSummary | null;
  version: number;
  items: CartItemView[];
  itemCount: number;
  subtotalInr: number;
  updatedAt: string | null;
}

interface CartRow {
  id: string;
  restaurant_id: string | null;
  version: string | number;
  updated_at: Date | string;
}

interface CartItemRow {
  dish_id: string;
  restaurant_id: string;
  quantity: number;
  name: string;
  veg_type: DishVegType;
  jain_friendly: boolean;
  spice_level: number;
  price: number | string;
  prep_minutes: number;
  rating: string | number | null;
  allergens: AllergenCode[] | null;
}

interface RestaurantSummaryRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  is_open: boolean;
  open_hours: string;
  lat: string | number;
  lng: string | number;
}

async function getOrCreateActiveCart(
  client: QueryRunner,
  userId: string
): Promise<CartRow> {
  const existing = await client.query<CartRow>(
    `SELECT id, restaurant_id, version, updated_at
       FROM carts
      WHERE user_id = $1 AND status = 'active'
      FOR UPDATE`,
    [userId]
  );
  if (existing.rows[0]) {
    return existing.rows[0];
  }

  const inserted = await client.query<CartRow>(
    `INSERT INTO carts (user_id, status)
     VALUES ($1, 'active')
     RETURNING id, restaurant_id, version, updated_at`,
    [userId]
  );
  return inserted.rows[0];
}

async function hydrateCart(
  runner: QueryRunner,
  cart: CartRow | undefined
): Promise<CartView> {
  if (!cart) {
    return {
      id: null,
      status: "active",
      restaurantId: null,
      restaurant: null,
      version: 0,
      items: [],
      itemCount: 0,
      subtotalInr: 0,
      updatedAt: null,
    };
  }

  const itemsRes = await runner.query<CartItemRow>(
    `SELECT ci.dish_id,
            ci.restaurant_id,
            ci.quantity,
            d.name,
            d.veg_type,
            d.jain_friendly,
            d.spice_level,
            d.price,
            d.prep_minutes,
            d.rating,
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
               d.jain_friendly, d.spice_level, d.price, d.prep_minutes, d.rating
      ORDER BY d.name ASC`,
    [cart.id]
  );

  const items: CartItemView[] = itemsRes.rows.map((row) => {
    const unitPrice = Number(row.price);
    const quantity = Number(row.quantity);
    return {
      dishId: row.dish_id,
      restaurantId: row.restaurant_id,
      name: row.name,
      vegType: row.veg_type,
      jainFriendly: row.jain_friendly,
      spiceLevel: Number(row.spice_level),
      unitPriceInr: unitPrice,
      prepMinutes: Number(row.prep_minutes),
      rating: row.rating === null ? null : Number(row.rating),
      allergens: Array.isArray(row.allergens) ? row.allergens : [],
      quantity,
      lineTotalInr: unitPrice * quantity,
    };
  });

  let restaurant: CartRestaurantSummary | null = null;
  if (cart.restaurant_id) {
    const rRes = await runner.query<RestaurantSummaryRow>(
      `SELECT id, name, city, cuisine, is_open, open_hours, lat, lng
         FROM restaurants
        WHERE id = $1`,
      [cart.restaurant_id]
    );
    const r = rRes.rows[0];
    if (r) {
      restaurant = {
        id: r.id,
        name: r.name,
        city: r.city,
        cuisine: r.cuisine,
        isOpen: r.is_open,
        openHours: r.open_hours,
        lat: Number(r.lat),
        lng: Number(r.lng),
      };
    }
  }

  const itemCount = items.reduce((sum, item) => sum + item.quantity, 0);
  const subtotalInr = items.reduce((sum, item) => sum + item.lineTotalInr, 0);

  return {
    id: cart.id,
    status: "active",
    restaurantId: cart.restaurant_id,
    restaurant,
    version: Number(cart.version),
    items,
    itemCount,
    subtotalInr,
    updatedAt: new Date(cart.updated_at).toISOString(),
  };
}

export async function getCart(db: DbPool, userId: string): Promise<CartView> {
  const res = await db.query<CartRow>(
    `SELECT id, restaurant_id, version, updated_at
       FROM carts
      WHERE user_id = $1 AND status = 'active'`,
    [userId]
  );
  return hydrateCart(db, res.rows[0]);
}

export async function addCartItem(
  db: DbPool,
  userId: string,
  input: { dishId: string; quantity: number; replaceCart?: boolean }
): Promise<CartView> {
  return withTransaction(db, async (client) => {
    const dishRes = await client.query<{
      id: string;
      restaurant_id: string;
      is_open: boolean;
      restaurant_name: string;
    }>(
      `SELECT d.id, d.restaurant_id, r.is_open, r.name AS restaurant_name
         FROM dishes d
         JOIN restaurants r ON r.id = d.restaurant_id
        WHERE d.id = $1`,
      [input.dishId]
    );
    const dish = dishRes.rows[0];
    if (!dish) {
      throw new AppError(404, "DISH_NOT_FOUND", `Dish ${input.dishId} not found`);
    }
    if (!dish.is_open) {
      throw new AppError(
        409,
        "RESTAURANT_CLOSED",
        `${dish.restaurant_name} is currently closed and cannot accept orders`
      );
    }

    const cart = await getOrCreateActiveCart(client, userId);

    const countRes = await client.query<{ count: string | number }>(
      `SELECT COUNT(*)::int AS count FROM cart_items WHERE cart_id = $1`,
      [cart.id]
    );
    const existingItemCount = Number(countRes.rows[0]?.count ?? 0);

    if (cart.restaurant_id && cart.restaurant_id !== dish.restaurant_id) {
      if (existingItemCount > 0 && !input.replaceCart) {
        throw new AppError(
          409,
          "CART_RESTAURANT_MISMATCH",
          "Your cart already contains items from another restaurant. Clear the cart or set replaceCart to true.",
          {
            currentRestaurantId: cart.restaurant_id,
            requestedRestaurantId: dish.restaurant_id,
          }
        );
      }

      if (existingItemCount > 0) {
        await client.query(`DELETE FROM cart_items WHERE cart_id = $1`, [cart.id]);
      }

      await client.query(
        `UPDATE carts
            SET restaurant_id = NULL,
                content_fingerprint = NULL,
                version = version + 1,
                updated_at = now()
          WHERE id = $1`,
        [cart.id]
      );
    }

    await client.query(
      `INSERT INTO cart_items (cart_id, dish_id, restaurant_id, quantity)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (cart_id, dish_id)
       DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity`,
      [cart.id, dish.id, dish.restaurant_id, input.quantity]
    );

    const refreshed = await client.query<CartRow>(
      `SELECT id, restaurant_id, version, updated_at FROM carts WHERE id = $1`,
      [cart.id]
    );
    return hydrateCart(client, refreshed.rows[0]);
  });
}

export async function updateCartItemQuantity(
  db: DbPool,
  userId: string,
  dishId: string,
  quantity: number
): Promise<CartView> {
  if (quantity === 0) {
    return removeCartItem(db, userId, dishId);
  }

  return withTransaction(db, async (client) => {
    const cartRes = await client.query<CartRow>(
      `SELECT id, restaurant_id, version, updated_at
         FROM carts
        WHERE user_id = $1 AND status = 'active'
        FOR UPDATE`,
      [userId]
    );
    const cart = cartRes.rows[0];
    if (!cart) {
      throw new AppError(404, "CART_ITEM_NOT_FOUND", "Item not found in active cart");
    }

    const updated = await client.query<{ dish_id: string }>(
      `UPDATE cart_items
          SET quantity = $3
        WHERE cart_id = $1 AND dish_id = $2
        RETURNING dish_id`,
      [cart.id, dishId, quantity]
    );
    if (updated.rows.length === 0) {
      throw new AppError(404, "CART_ITEM_NOT_FOUND", `Dish ${dishId} is not in your cart`);
    }

    const refreshed = await client.query<CartRow>(
      `SELECT id, restaurant_id, version, updated_at FROM carts WHERE id = $1`,
      [cart.id]
    );
    return hydrateCart(client, refreshed.rows[0]);
  });
}

export async function removeCartItem(
  db: DbPool,
  userId: string,
  dishId: string
): Promise<CartView> {
  return withTransaction(db, async (client) => {
    const cartRes = await client.query<CartRow>(
      `SELECT id, restaurant_id, version, updated_at
         FROM carts
        WHERE user_id = $1 AND status = 'active'
        FOR UPDATE`,
      [userId]
    );
    const cart = cartRes.rows[0];
    if (!cart) {
      throw new AppError(404, "CART_ITEM_NOT_FOUND", "Item not found in active cart");
    }

    const deleted = await client.query<{ dish_id: string }>(
      `DELETE FROM cart_items
        WHERE cart_id = $1 AND dish_id = $2
        RETURNING dish_id`,
      [cart.id, dishId]
    );
    if (deleted.rows.length === 0) {
      throw new AppError(404, "CART_ITEM_NOT_FOUND", `Dish ${dishId} is not in your cart`);
    }

    const remainingRes = await client.query<{ count: string | number }>(
      `SELECT COUNT(*)::int AS count FROM cart_items WHERE cart_id = $1`,
      [cart.id]
    );
    if (Number(remainingRes.rows[0]?.count ?? 0) === 0) {
      await client.query(
        `UPDATE carts
            SET restaurant_id = NULL,
                content_fingerprint = NULL,
                updated_at = now()
          WHERE id = $1`,
        [cart.id]
      );
    }

    const refreshed = await client.query<CartRow>(
      `SELECT id, restaurant_id, version, updated_at FROM carts WHERE id = $1`,
      [cart.id]
    );
    return hydrateCart(client, refreshed.rows[0]);
  });
}

export async function clearCart(db: DbPool, userId: string): Promise<CartView> {
  return withTransaction(db, async (client) => {
    const cartRes = await client.query<CartRow>(
      `SELECT id, restaurant_id, version, updated_at
         FROM carts
        WHERE user_id = $1 AND status = 'active'
        FOR UPDATE`,
      [userId]
    );
    const cart = cartRes.rows[0];
    if (!cart) {
      return hydrateCart(client, undefined);
    }

    await client.query(`DELETE FROM cart_items WHERE cart_id = $1`, [cart.id]);
    await client.query(
      `UPDATE carts
          SET restaurant_id = NULL,
              content_fingerprint = NULL,
              version = version + 1,
              updated_at = now()
        WHERE id = $1`,
      [cart.id]
    );

    const refreshed = await client.query<CartRow>(
      `SELECT id, restaurant_id, version, updated_at FROM carts WHERE id = $1`,
      [cart.id]
    );
    return hydrateCart(client, refreshed.rows[0]);
  });
}
