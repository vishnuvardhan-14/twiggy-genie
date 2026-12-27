import type { DbPool } from "../db/types";
import {
  AllergenCode,
  ChallengeDiet,
  DishVegType,
  escapeLikePattern,
  getDietSqlPredicate,
} from "../utils/diet";
import { AppError } from "../utils/errors";

export interface RestaurantSearchFilters {
  city?: string;
  cuisine?: string;
  q?: string;
  diet?: ChallengeDiet;
  excludeAllergens?: AllergenCode[];
  minRating?: number;
  priceBand?: number;
  minPriceBand?: number;
  maxPriceBand?: number;
  maxPrice?: number;
  isOpen?: boolean;
  sortBy?: "rating" | "name" | "price_band";
  limit: number;
  offset: number;
}

export interface RestaurantView {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number | null;
  openHours: string;
  isOpen: boolean;
  priceBand: number | null;
  matchingDishCount?: number;
}

export interface DishView {
  id: string;
  restaurantId: string;
  name: string;
  vegType: DishVegType;
  jainFriendly: boolean;
  spiceLevel: number;
  priceInr: number;
  prepMinutes: number;
  rating: number | null;
  allergens: AllergenCode[];
}

export interface MenuFilters {
  diet?: ChallengeDiet;
  vegType?: DishVegType;
  jainFriendly?: boolean;
  excludeAllergens?: AllergenCode[];
  minPrice?: number;
  maxPrice?: number;
  maxSpice?: number;
  maxPrepMinutes?: number;
  q?: string;
  sortBy?: "price" | "rating" | "prep_minutes" | "name";
}

interface RestaurantRow {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: string | number;
  lng: string | number;
  rating: string | number | null;
  open_hours: string;
  is_open: boolean;
  price_band: number | null;
  matching_dish_count?: string | number;
}

interface DishRow {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: DishVegType;
  jain_friendly: boolean;
  spice_level: number;
  price: number | string;
  prep_minutes: number;
  rating: string | number | null;
  allergens: AllergenCode[] | null;
}

function mapRestaurant(row: RestaurantRow): RestaurantView {
  return {
    id: row.id,
    name: row.name,
    city: row.city,
    cuisine: row.cuisine,
    description: row.description,
    lat: Number(row.lat),
    lng: Number(row.lng),
    rating: row.rating === null ? null : Number(row.rating),
    openHours: row.open_hours,
    isOpen: row.is_open,
    priceBand: row.price_band === null ? null : Number(row.price_band),
    ...(row.matching_dish_count !== undefined
      ? { matchingDishCount: Number(row.matching_dish_count) }
      : {}),
  };
}

function mapDish(row: DishRow): DishView {
  return {
    id: row.id,
    restaurantId: row.restaurant_id,
    name: row.name,
    vegType: row.veg_type,
    jainFriendly: row.jain_friendly,
    spiceLevel: Number(row.spice_level),
    priceInr: Number(row.price),
    prepMinutes: Number(row.prep_minutes),
    rating: row.rating === null ? null : Number(row.rating),
    allergens: Array.isArray(row.allergens) ? row.allergens : [],
  };
}

export async function searchRestaurants(
  db: DbPool,
  filters: RestaurantSearchFilters
): Promise<{ restaurants: RestaurantView[]; total: number }> {
  const params: unknown[] = [];
  const where: string[] = [];

  if (filters.city) {
    params.push(filters.city.trim());
    where.push(`LOWER(r.city) = LOWER($${params.length})`);
  }
  if (filters.cuisine) {
    params.push(`%${escapeLikePattern(filters.cuisine.trim())}%`);
    where.push(`r.cuisine ILIKE $${params.length} ESCAPE '\\'`);
  }
  if (filters.q) {
    params.push(`%${escapeLikePattern(filters.q.trim())}%`);
    const p = params.length;
    where.push(
      `(r.name ILIKE $${p} ESCAPE '\\' OR r.cuisine ILIKE $${p} ESCAPE '\\' OR r.description ILIKE $${p} ESCAPE '\\')`
    );
  }
  if (filters.minRating !== undefined) {
    params.push(filters.minRating);
    where.push(`r.rating >= $${params.length}`);
  }
  if (filters.priceBand !== undefined) {
    params.push(filters.priceBand);
    where.push(`r.price_band = $${params.length}`);
  }
  if (filters.minPriceBand !== undefined) {
    params.push(filters.minPriceBand);
    where.push(`r.price_band >= $${params.length}`);
  }
  if (filters.maxPriceBand !== undefined) {
    params.push(filters.maxPriceBand);
    where.push(`r.price_band <= $${params.length}`);
  }
  if (filters.isOpen !== undefined) {
    params.push(filters.isOpen);
    where.push(`r.is_open = $${params.length}`);
  }

  const dishConditions: string[] = ["d.restaurant_id = r.id"];
  const hasDishFilters =
    filters.diet !== undefined ||
    (filters.excludeAllergens && filters.excludeAllergens.length > 0) ||
    filters.maxPrice !== undefined;

  if (filters.diet) {
    dishConditions.push(getDietSqlPredicate(filters.diet, "d"));
  }
  if (filters.excludeAllergens && filters.excludeAllergens.length > 0) {
    params.push(filters.excludeAllergens);
    dishConditions.push(
      `NOT EXISTS (
         SELECT 1
           FROM dish_allergens da
          WHERE da.dish_id = d.id
            AND da.allergen_code = ANY($${params.length}::text[])
       )`
    );
  }
  if (filters.maxPrice !== undefined) {
    params.push(filters.maxPrice);
    dishConditions.push(`d.price <= $${params.length}`);
  }

  if (hasDishFilters) {
    where.push(
      `EXISTS (SELECT 1 FROM dishes d WHERE ${dishConditions.join(" AND ")})`
    );
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  const orderByMap: Record<NonNullable<RestaurantSearchFilters["sortBy"]>, string> = {
    rating: "r.rating DESC NULLS LAST, r.name ASC",
    name: "r.name ASC",
    price_band: "r.price_band ASC NULLS LAST, r.rating DESC NULLS LAST",
  };
  const orderBySql = orderByMap[filters.sortBy ?? "rating"];

  const dishCountSelect = hasDishFilters
    ? `, (SELECT COUNT(*)::int FROM dishes d WHERE ${dishConditions.join(" AND ")}) AS matching_dish_count`
    : "";

  const countRes = await db.query<{ total: string | number }>(
    `SELECT COUNT(*)::int AS total FROM restaurants r ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.total ?? 0);

  const listParams = [...params, filters.limit, filters.offset];
  const limitParam = listParams.length - 1;
  const offsetParam = listParams.length;

  const listRes = await db.query<RestaurantRow>(
    `SELECT r.id, r.name, r.city, r.cuisine, r.description, r.lat, r.lng,
            r.rating, r.open_hours, r.is_open, r.price_band${dishCountSelect}
       FROM restaurants r
       ${whereSql}
      ORDER BY ${orderBySql}
      LIMIT $${limitParam} OFFSET $${offsetParam}`,
    listParams
  );

  return {
    restaurants: listRes.rows.map(mapRestaurant),
    total,
  };
}

export async function getRestaurantById(
  db: DbPool,
  restaurantId: string
): Promise<RestaurantView> {
  const res = await db.query<RestaurantRow>(
    `SELECT id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band
       FROM restaurants
      WHERE id = $1`,
    [restaurantId]
  );
  const row = res.rows[0];
  if (!row) {
    throw new AppError(404, "RESTAURANT_NOT_FOUND", `Restaurant ${restaurantId} not found`);
  }
  return mapRestaurant(row);
}

export async function getRestaurantMenu(
  db: DbPool,
  restaurantId: string,
  filters: MenuFilters
): Promise<{ restaurant: RestaurantView; dishes: DishView[] }> {
  const restaurant = await getRestaurantById(db, restaurantId);

  const params: unknown[] = [restaurantId];
  const where: string[] = ["d.restaurant_id = $1"];

  if (filters.diet) {
    where.push(getDietSqlPredicate(filters.diet, "d"));
  }
  if (filters.vegType) {
    params.push(filters.vegType);
    where.push(`d.veg_type = $${params.length}::dish_veg_type`);
  }
  if (filters.jainFriendly !== undefined) {
    params.push(filters.jainFriendly);
    where.push(`d.jain_friendly = $${params.length}`);
  }
  if (filters.excludeAllergens && filters.excludeAllergens.length > 0) {
    params.push(filters.excludeAllergens);
    where.push(
      `NOT EXISTS (
         SELECT 1
           FROM dish_allergens da2
          WHERE da2.dish_id = d.id
            AND da2.allergen_code = ANY($${params.length}::text[])
       )`
    );
  }
  if (filters.minPrice !== undefined) {
    params.push(filters.minPrice);
    where.push(`d.price >= $${params.length}`);
  }
  if (filters.maxPrice !== undefined) {
    params.push(filters.maxPrice);
    where.push(`d.price <= $${params.length}`);
  }
  if (filters.maxSpice !== undefined) {
    params.push(filters.maxSpice);
    where.push(`d.spice_level <= $${params.length}`);
  }
  if (filters.maxPrepMinutes !== undefined) {
    params.push(filters.maxPrepMinutes);
    where.push(`d.prep_minutes <= $${params.length}`);
  }
  if (filters.q) {
    params.push(`%${escapeLikePattern(filters.q.trim())}%`);
    where.push(`d.name ILIKE $${params.length} ESCAPE '\\'`);
  }

  const orderByMap: Record<NonNullable<MenuFilters["sortBy"]>, string> = {
    price: "d.price ASC, d.name ASC",
    rating: "d.rating DESC NULLS LAST, d.name ASC",
    prep_minutes: "d.prep_minutes ASC, d.price ASC",
    name: "d.name ASC",
  };
  const orderBySql = orderByMap[filters.sortBy ?? "rating"];

  const dishRes = await db.query<DishRow>(
    `SELECT d.id,
            d.restaurant_id,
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
       FROM dishes d
       LEFT JOIN dish_allergens da ON da.dish_id = d.id
      WHERE ${where.join(" AND ")}
      GROUP BY d.id
      ORDER BY ${orderBySql}`,
    params
  );

  return {
    restaurant,
    dishes: dishRes.rows.map(mapDish),
  };
}
