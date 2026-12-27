import assert from "node:assert/strict";
import crypto from "crypto";
import { describe, it } from "node:test";
import request from "supertest";
import { createApp } from "../../src/app";
import type { DbClient, DbPool, QueryResultLike } from "../../src/db/types";
import type { AllergenCode, ChallengeDiet, DishVegType, OrderStatus } from "../../src/utils/diet";

interface MockUser {
  id: string;
  email: string;
  external_subject: string;
  created_at: Date;
}

interface MockProfile {
  user_id: string;
  diet: ChallengeDiet;
  city: string;
  budget_inr: number;
  updated_at: Date;
}

interface MockToken {
  token_hash: Buffer;
  user_id: string;
  created_at: Date;
  expires_at: Date;
  revoked_at: Date | null;
  last_used_at: Date | null;
}

interface MockAddress {
  id: string;
  user_id: string;
  label: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string | null;
  postal_code: string | null;
  latitude: number | null;
  longitude: number | null;
  created_at: Date;
}

interface MockRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface MockDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: DishVegType;
  jain_friendly: boolean;
  spice_level: number;
  price: number;
  prep_minutes: number;
  rating: number;
  allergens: AllergenCode[];
}

interface MockCart {
  id: string;
  user_id: string;
  restaurant_id: string | null;
  version: number;
  content_fingerprint: Buffer | null;
  status: "active" | "converted" | "abandoned";
  created_at: Date;
  updated_at: Date;
}

interface MockCartItem {
  cart_id: string;
  dish_id: string;
  restaurant_id: string;
  quantity: number;
}

interface MockConfirmation {
  confirmation_id_hash: Buffer;
  user_id: string;
  address_id: string;
  cart_id: string;
  restaurant_id: string;
  cart_version: number;
  cart_fingerprint: Buffer;
  cart_snapshot: Record<string, unknown>;
  created_at: Date;
  expires_at: Date;
  used_at: Date | null;
  order_id: string | null;
}

interface MockOrder {
  id: string;
  user_id: string;
  address_id: string;
  restaurant_id: string;
  confirmation_id_hash: Buffer;
  status: OrderStatus;
  total_inr: number;
  created_at: Date;
  updated_at: Date;
}

interface MockOrderItem {
  order_id: string;
  dish_id: string;
  restaurant_id: string;
  dish_name_snapshot: string;
  restaurant_name_snapshot: string;
  quantity: number;
  unit_price_inr: number;
}

/**
 * In-memory PostgreSQL double modeling Twiggy Genie's exact schema constraints,
 * triggers, and `place_order` stored procedure semantics for deterministic API tests.
 */
export function createMockDb() {
  const users = new Map<string, MockUser>();
  const profiles = new Map<string, MockProfile>();
  const userAllergens = new Map<string, Set<AllergenCode>>();
  const tokens: MockToken[] = [];
  const addresses = new Map<string, MockAddress>();
  const carts = new Map<string, MockCart>();
  const cartItems: MockCartItem[] = [];
  const confirmations: MockConfirmation[] = [];
  const orders = new Map<string, MockOrder>();
  const orderItems: MockOrderItem[] = [];

  const restaurants: MockRestaurant[] = [
    {
      id: "R001",
      name: "Chaat Hub 1",
      city: "Bengaluru",
      cuisine: "South Indian",
      description: "South Indian favourites in Bengaluru.",
      lat: 13.04221,
      lng: 77.61355,
      rating: 4.7,
      open_hours: "10:00-23:00",
      is_open: true,
      price_band: 2,
    },
    {
      id: "R002",
      name: "Dosa Express 2",
      city: "Mumbai",
      cuisine: "South Indian",
      description: "South Indian favourites in Mumbai.",
      lat: 19.11535,
      lng: 72.9464,
      rating: 3.9,
      open_hours: "10:00-23:00",
      is_open: true,
      price_band: 3,
    },
    {
      id: "R013",
      name: "Spice Junction 13",
      city: "Bengaluru",
      cuisine: "Street Food",
      description: "Closed restaurant test fixture.",
      lat: 12.91177,
      lng: 77.5361,
      rating: 3.6,
      open_hours: "10:00-23:00",
      is_open: false,
      price_band: 3,
    },
  ];

  const dishes: MockDish[] = [
    {
      id: "D0001",
      restaurant_id: "R001",
      name: "Masala Dosa",
      veg_type: "veg",
      jain_friendly: true,
      spice_level: 2,
      price: 150,
      prep_minutes: 15,
      rating: 4.6,
      allergens: ["dairy"],
    },
    {
      id: "D0002",
      restaurant_id: "R001",
      name: "Peanut Chutney Idli",
      veg_type: "veg",
      jain_friendly: false,
      spice_level: 1,
      price: 120,
      prep_minutes: 10,
      rating: 4.3,
      allergens: ["peanut"],
    },
    {
      id: "D0003",
      restaurant_id: "R001",
      name: "Egg Curry Rice",
      veg_type: "egg",
      jain_friendly: false,
      spice_level: 3,
      price: 280,
      prep_minutes: 20,
      rating: 4.5,
      allergens: ["egg"],
    },
    {
      id: "D0026",
      restaurant_id: "R002",
      name: "Mumbai Mysore Dosa",
      veg_type: "veg",
      jain_friendly: true,
      spice_level: 3,
      price: 220,
      prep_minutes: 18,
      rating: 4.2,
      allergens: [],
    },
    {
      id: "D0301",
      restaurant_id: "R013",
      name: "Closed Shop Chaat",
      veg_type: "veg",
      jain_friendly: false,
      spice_level: 2,
      price: 90,
      prep_minutes: 10,
      rating: 3.5,
      allergens: [],
    },
  ];

  const dishById = (id: string) => dishes.find((d) => d.id === id);
  const restById = (id: string) => restaurants.find((r) => r.id === id);

  const normalize = (sql: string) => sql.replace(/\s+/g, " ").trim();

  async function execute<T>(rawSql: string, values: unknown[] = []): Promise<QueryResultLike<T>> {
    const sql = normalize(rawSql);
    const out = (rows: unknown[], rowCount = rows.length): QueryResultLike<T> => ({
      rows: rows as T[],
      rowCount,
    });

    if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") return out([]);
    if (sql === "SELECT 1 AS ok") return out([{ ok: 1 }]);

    // Users & Auth
    if (sql.startsWith("SELECT id FROM users WHERE lower(email) = $1")) {
      const email = String(values[0]);
      const found = [...users.values()].filter((u) => u.email.toLowerCase() === email);
      return out(found.map((u) => ({ id: u.id })));
    }
    if (sql.startsWith("INSERT INTO users (external_subject, email)")) {
      const user: MockUser = {
        id: crypto.randomUUID(),
        external_subject: String(values[0]),
        email: String(values[1]),
        created_at: new Date(),
      };
      users.set(user.id, user);
      return out([user]);
    }
    if (sql.startsWith("SELECT id, email, external_subject, created_at FROM users WHERE lower(email) = $1")) {
      const email = String(values[0]);
      const found = [...users.values()].filter((u) => u.email.toLowerCase() === email);
      return out(found);
    }
    if (sql.startsWith("INSERT INTO api_tokens (token_hash, user_id, expires_at)")) {
      const now = new Date();
      const ttlSecs = Number(values[2]);
      const token: MockToken = {
        token_hash: Buffer.from(values[0] as Buffer),
        user_id: String(values[1]),
        created_at: now,
        expires_at: new Date(now.getTime() + ttlSecs * 1000),
        revoked_at: null,
        last_used_at: null,
      };
      tokens.push(token);
      return out([{ expires_at: token.expires_at }]);
    }
    if (sql.startsWith("SELECT t.user_id, u.email FROM api_tokens t")) {
      const hash = values[0] as Buffer;
      const now = Date.now();
      const token = tokens.find(
        (t) =>
          t.token_hash.equals(hash) &&
          t.revoked_at === null &&
          t.expires_at.getTime() > now
      );
      if (!token) return out([]);
      const user = users.get(token.user_id);
      if (!user) return out([]);
      return out([{ user_id: user.id, email: user.email }]);
    }
    if (sql.startsWith("UPDATE api_tokens SET last_used_at =")) {
      const hash = values[0] as Buffer;
      const token = tokens.find((t) => t.token_hash.equals(hash));
      if (token) token.last_used_at = new Date();
      return out([], token ? 1 : 0);
    }
    if (sql.startsWith("UPDATE api_tokens SET revoked_at =")) {
      const hash = values[0] as Buffer;
      const token = tokens.find((t) => t.token_hash.equals(hash) && t.revoked_at === null);
      if (token) token.revoked_at = new Date();
      return out([], token ? 1 : 0);
    }

    // Profile & Allergens
    if (sql.startsWith("INSERT INTO user_profiles")) {
      const profile: MockProfile = {
        user_id: String(values[0]),
        diet: values[1] as ChallengeDiet,
        city: String(values[2]),
        budget_inr: Number(values[3]),
        updated_at: new Date(),
      };
      profiles.set(profile.user_id, profile);
      return out([profile]);
    }
    if (sql.startsWith("SELECT diet, city, budget_inr FROM user_profiles")) {
      const p = profiles.get(String(values[0]));
      return out(p ? [p] : []);
    }
    if (sql.startsWith("SELECT diet, budget_inr FROM user_profiles")) {
      const p = profiles.get(String(values[0]));
      return out(p ? [p] : []);
    }
    if (sql.startsWith("UPDATE user_profiles SET diet =")) {
      const p = profiles.get(String(values[0]));
      if (p) {
        p.diet = values[1] as ChallengeDiet;
        p.city = String(values[2]);
        p.budget_inr = Number(values[3]);
        p.updated_at = new Date();
      }
      return out([], p ? 1 : 0);
    }
    if (sql.startsWith("SELECT u.id AS user_id, u.email, p.diet")) {
      const user = users.get(String(values[0]));
      if (!user) return out([]);
      const p = profiles.get(user.id);
      return out([
        {
          user_id: user.id,
          email: user.email,
          diet: p?.diet ?? null,
          city: p?.city ?? null,
          budget_inr: p?.budget_inr ?? null,
          updated_at: p?.updated_at ?? null,
        },
      ]);
    }
    if (sql.startsWith("INSERT INTO user_allergens")) {
      const uid = String(values[0]);
      const set = userAllergens.get(uid) ?? new Set<AllergenCode>();
      set.add(values[1] as AllergenCode);
      userAllergens.set(uid, set);
      return out([]);
    }
    if (sql.startsWith("DELETE FROM user_allergens")) {
      userAllergens.delete(String(values[0]));
      return out([]);
    }
    if (sql.startsWith("SELECT allergen_code FROM user_allergens")) {
      const list = [...(userAllergens.get(String(values[0])) ?? new Set<AllergenCode>())].sort();
      return out(list.map((c) => ({ allergen_code: c })));
    }

    // Addresses
    if (sql.startsWith("INSERT INTO addresses")) {
      const addr: MockAddress = {
        id: crypto.randomUUID(),
        user_id: String(values[0]),
        label: (values[1] as string | null) ?? null,
        line1: String(values[2]),
        line2: (values[3] as string | null) ?? null,
        city: String(values[4]),
        state: (values[5] as string | null) ?? null,
        postal_code: (values[6] as string | null) ?? null,
        latitude: values[7] !== null && values[7] !== undefined ? Number(values[7]) : null,
        longitude: values[8] !== null && values[8] !== undefined ? Number(values[8]) : null,
        created_at: new Date(),
      };
      addresses.set(addr.id, addr);
      return out([addr]);
    }
    if (sql.startsWith("SELECT id, label, line1, line2, city, state, postal_code, latitude, longitude, created_at FROM addresses WHERE user_id = $1")) {
      return out([...addresses.values()].filter((a) => a.user_id === String(values[0])));
    }
    if (
      sql.startsWith("SELECT id, label, line1, line2, city, state, postal_code, latitude, longitude") &&
      sql.includes("FROM addresses WHERE id = $1 AND user_id = $2")
    ) {
      const a = addresses.get(String(values[0]));
      return out(a && a.user_id === String(values[1]) ? [a] : []);
    }
    if (sql.startsWith("UPDATE addresses SET label =")) {
      const a = addresses.get(String(values[0]));
      if (!a || a.user_id !== String(values[1])) return out([]);
      a.label = values[2] as string | null;
      a.line1 = String(values[3]);
      a.line2 = values[4] as string | null;
      a.city = String(values[5]);
      a.state = values[6] as string | null;
      a.postal_code = values[7] as string | null;
      a.latitude = values[8] !== null && values[8] !== undefined ? Number(values[8]) : null;
      a.longitude = values[9] !== null && values[9] !== undefined ? Number(values[9]) : null;
      return out([a]);
    }
    if (sql.startsWith("DELETE FROM addresses WHERE id = $1 AND user_id = $2")) {
      const a = addresses.get(String(values[0]));
      if (!a || a.user_id !== String(values[1])) return out([]);
      addresses.delete(a.id);
      return out([{ id: a.id }]);
    }

    // Restaurants & Dishes
    if (sql.startsWith("SELECT COUNT(*)::int AS total FROM restaurants r")) {
      return out([{ total: filterRestaurants(sql, values).length }]);
    }
    if (sql.includes("FROM restaurants r") && sql.includes("LIMIT $")) {
      const filtered = filterRestaurants(sql, values);
      const limit = Number(values[values.length - 2]);
      const offset = Number(values[values.length - 1]);
      return out(
        filtered.slice(offset, offset + limit).map((r) => ({
          ...r,
          matching_dish_count: dishes.filter((d) => d.restaurant_id === r.id).length,
        }))
      );
    }
    if (sql.startsWith("SELECT id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band FROM restaurants WHERE id = $1")) {
      const r = restById(String(values[0]));
      return out(r ? [r] : []);
    }
    if (sql.startsWith("SELECT id, name, city, cuisine, is_open, open_hours, lat, lng FROM restaurants WHERE id = $1")) {
      const r = restById(String(values[0]));
      return out(r ? [r] : []);
    }
    if (sql.startsWith("SELECT id, name, city, cuisine, lat, lng, is_open FROM restaurants WHERE id = $1")) {
      const r = restById(String(values[0]));
      return out(r ? [r] : []);
    }
    if (sql.includes("FROM dishes d LEFT JOIN dish_allergens da ON da.dish_id = d.id WHERE d.restaurant_id = $1")) {
      const rid = String(values[0]);
      let list = dishes.filter((d) => d.restaurant_id === rid);
      if (sql.includes("d.veg_type = 'veg' AND d.jain_friendly = true")) {
        list = list.filter((d) => d.veg_type === "veg" && d.jain_friendly);
      } else if (sql.includes("d.veg_type = 'veg'")) {
        list = list.filter((d) => d.veg_type === "veg");
      } else if (sql.includes("d.veg_type IN ('veg', 'egg')")) {
        list = list.filter((d) => d.veg_type === "veg" || d.veg_type === "egg");
      }
      const allergenIdxMatch = sql.match(/da2\.allergen_code = ANY\(\$(\d+)::text\[\]\)/);
      if (allergenIdxMatch) {
        const excluded = new Set(values[Number(allergenIdxMatch[1]) - 1] as string[]);
        list = list.filter((d) => !d.allergens.some((a) => excluded.has(a)));
      }
      const maxPriceMatch = sql.match(/d\.price <= \$(\d+)/);
      if (maxPriceMatch) {
        const maxPrice = Number(values[Number(maxPriceMatch[1]) - 1]);
        list = list.filter((d) => d.price <= maxPrice);
      }
      return out(list);
    }
    if (sql.startsWith("SELECT d.id, d.restaurant_id, r.is_open, r.name AS restaurant_name FROM dishes d")) {
      const d = dishById(String(values[0]));
      if (!d) return out([]);
      const r = restById(d.restaurant_id)!;
      return out([{ id: d.id, restaurant_id: d.restaurant_id, is_open: r.is_open, restaurant_name: r.name }]);
    }

    // Carts
    if (sql.startsWith("SELECT id, restaurant_id, version, updated_at FROM carts WHERE user_id = $1 AND status = 'active'") ||
        sql.startsWith("SELECT id, restaurant_id, version, status FROM carts WHERE user_id = $1 AND status = 'active'")) {
      const c = [...carts.values()].find((cart) => cart.user_id === String(values[0]) && cart.status === "active");
      return out(c ? [c] : []);
    }
    if (sql.startsWith("SELECT id, restaurant_id, version, updated_at FROM carts WHERE id = $1")) {
      const c = carts.get(String(values[0]));
      return out(c ? [c] : []);
    }
    if (sql.startsWith("INSERT INTO carts (user_id, status)")) {
      const cart: MockCart = {
        id: crypto.randomUUID(),
        user_id: String(values[0]),
        restaurant_id: null,
        version: 0,
        content_fingerprint: null,
        status: "active",
        created_at: new Date(),
        updated_at: new Date(),
      };
      carts.set(cart.id, cart);
      return out([cart]);
    }
    if (sql.startsWith("SELECT COUNT(*)::int AS count FROM cart_items WHERE cart_id = $1")) {
      return out([{ count: cartItems.filter((ci) => ci.cart_id === String(values[0])).length }]);
    }
    if (sql.startsWith("UPDATE carts SET restaurant_id = NULL")) {
      const c = carts.get(String(values[0]));
      if (c) {
        if (cartItems.some((ci) => ci.cart_id === c.id)) {
          throw new Error("A cart with items cannot change restaurants");
        }
        c.restaurant_id = null;
        c.content_fingerprint = null;
        if (sql.includes("version = version + 1")) c.version += 1;
        c.updated_at = new Date();
      }
      return out([], c ? 1 : 0);
    }
    if (sql.startsWith("UPDATE carts SET content_fingerprint = $2")) {
      const c = carts.get(String(values[0]));
      if (c) {
        c.content_fingerprint = Buffer.from(values[1] as Buffer);
        c.updated_at = new Date();
      }
      return out([], c ? 1 : 0);
    }
    if (sql.startsWith("INSERT INTO cart_items")) {
      const cartId = String(values[0]);
      const dishId = String(values[1]);
      const restId = String(values[2]);
      const qty = Number(values[3]);
      const cart = carts.get(cartId)!;
      if (cart.restaurant_id === null) {
        cart.restaurant_id = restId;
      } else if (cart.restaurant_id !== restId) {
        throw new Error(`Dish restaurant ${restId} does not match cart restaurant ${cart.restaurant_id}`);
      }
      const existing = cartItems.find((ci) => ci.cart_id === cartId && ci.dish_id === dishId);
      if (existing) {
        existing.quantity += qty;
      } else {
        cartItems.push({ cart_id: cartId, dish_id: dishId, restaurant_id: restId, quantity: qty });
      }
      cart.version += 1;
      cart.content_fingerprint = null;
      cart.updated_at = new Date();
      return out([]);
    }
    if (sql.startsWith("UPDATE cart_items SET quantity = $3")) {
      const cartId = String(values[0]);
      const dishId = String(values[1]);
      const item = cartItems.find((ci) => ci.cart_id === cartId && ci.dish_id === dishId);
      if (!item) return out([]);
      item.quantity = Number(values[2]);
      const cart = carts.get(cartId)!;
      cart.version += 1;
      cart.content_fingerprint = null;
      cart.updated_at = new Date();
      return out([{ dish_id: dishId }]);
    }
    if (sql.startsWith("DELETE FROM cart_items WHERE cart_id = $1 AND dish_id = $2")) {
      const cartId = String(values[0]);
      const dishId = String(values[1]);
      const idx = cartItems.findIndex((ci) => ci.cart_id === cartId && ci.dish_id === dishId);
      if (idx === -1) return out([]);
      cartItems.splice(idx, 1);
      const cart = carts.get(cartId)!;
      cart.version += 1;
      cart.content_fingerprint = null;
      cart.updated_at = new Date();
      return out([{ dish_id: dishId }]);
    }
    if (sql.startsWith("DELETE FROM cart_items WHERE cart_id = $1")) {
      const cartId = String(values[0]);
      for (let i = cartItems.length - 1; i >= 0; i--) {
        if (cartItems[i].cart_id === cartId) cartItems.splice(i, 1);
      }
      return out([]);
    }
    if (sql.includes("FROM cart_items ci JOIN dishes d ON d.id = ci.dish_id") && sql.includes("WHERE ci.cart_id = $1")) {
      const cartId = String(values[0]);
      const rows = cartItems
        .filter((ci) => ci.cart_id === cartId)
        .map((ci) => {
          const d = dishById(ci.dish_id)!;
          return {
            dish_id: ci.dish_id,
            restaurant_id: ci.restaurant_id,
            quantity: ci.quantity,
            name: d.name,
            veg_type: d.veg_type,
            jain_friendly: d.jain_friendly,
            spice_level: d.spice_level,
            price: d.price,
            prep_minutes: d.prep_minutes,
            rating: d.rating,
            allergens: d.allergens,
          };
        });
      return out(rows);
    }

    // Order confirmations & place_order
    if (sql.startsWith("INSERT INTO order_confirmations")) {
      const now = new Date();
      const ttlSecs = Number(values[8]);
      const conf: MockConfirmation = {
        confirmation_id_hash: Buffer.from(values[0] as Buffer),
        user_id: String(values[1]),
        address_id: String(values[2]),
        cart_id: String(values[3]),
        restaurant_id: String(values[4]),
        cart_version: Number(values[5]),
        cart_fingerprint: Buffer.from(values[6] as Buffer),
        cart_snapshot: JSON.parse(String(values[7])),
        created_at: now,
        expires_at: new Date(now.getTime() + ttlSecs * 1000),
        used_at: null,
        order_id: null,
      };
      confirmations.push(conf);
      return out([{ expires_at: conf.expires_at }]);
    }
    if (sql.startsWith("CALL place_order(")) {
      const userId = String(values[0]);
      const hash = values[1] as Buffer;
      const conf = confirmations.find(
        (c) => c.user_id === userId && c.confirmation_id_hash.equals(hash)
      );
      if (!conf) throw new Error("Confirmation not found");
      if (conf.used_at !== null || conf.order_id !== null) {
        throw new Error("Confirmation has already been used");
      }
      if (conf.expires_at.getTime() <= Date.now()) {
        throw new Error("Confirmation has expired");
      }
      const cart = carts.get(conf.cart_id);
      if (!cart || cart.user_id !== userId) throw new Error("Confirmation cart not found");
      if (cart.status !== "active") throw new Error("Cart is not active");
      if (cart.restaurant_id !== conf.restaurant_id) {
        throw new Error("Confirmation cart restaurant mismatch");
      }
      if (
        cart.version !== conf.cart_version ||
        !cart.content_fingerprint ||
        !cart.content_fingerprint.equals(conf.cart_fingerprint)
      ) {
        throw new Error("Cart changed after preview");
      }
      const rest = restById(conf.restaurant_id);
      if (!rest || !rest.is_open) throw new Error(`Restaurant ${conf.restaurant_id} is closed`);
      const items = cartItems.filter((ci) => ci.cart_id === cart.id);
      if (items.length === 0) throw new Error("Cannot place an empty cart");

      const total = items.reduce((sum, ci) => sum + ci.quantity * dishById(ci.dish_id)!.price, 0);
      const orderId = crypto.randomUUID();
      const now = new Date();

      conf.used_at = now;
      conf.order_id = orderId;

      orders.set(orderId, {
        id: orderId,
        user_id: userId,
        address_id: conf.address_id,
        restaurant_id: conf.restaurant_id,
        confirmation_id_hash: conf.confirmation_id_hash,
        status: "PLACED",
        total_inr: total,
        created_at: now,
        updated_at: now,
      });

      for (const ci of items) {
        const d = dishById(ci.dish_id)!;
        orderItems.push({
          order_id: orderId,
          dish_id: ci.dish_id,
          restaurant_id: ci.restaurant_id,
          dish_name_snapshot: d.name,
          restaurant_name_snapshot: rest.name,
          quantity: ci.quantity,
          unit_price_inr: d.price,
        });
      }
      cart.status = "converted";
      cart.updated_at = now;
      return out([]);
    }
    if (sql.startsWith("SELECT order_id FROM order_confirmations")) {
      const userId = String(values[0]);
      const hash = values[1] as Buffer;
      const conf = confirmations.find(
        (c) => c.user_id === userId && c.confirmation_id_hash.equals(hash)
      );
      return out(conf?.order_id ? [{ order_id: conf.order_id }] : []);
    }

    // Orders
    if (sql.startsWith("SELECT COUNT(*)::int AS total FROM orders o")) {
      const userId = String(values[0]);
      let list = [...orders.values()].filter((o) => o.user_id === userId);
      if (sql.includes("o.status = $2")) {
        list = list.filter((o) => o.status === values[1]);
      }
      return out([{ total: list.length }]);
    }
    if (sql.startsWith("SELECT o.id, o.user_id, o.address_id, o.restaurant_id, r.name AS restaurant_name") && sql.includes("LIMIT $")) {
      const userId = String(values[0]);
      let list = [...orders.values()].filter((o) => o.user_id === userId);
      if (sql.includes("o.status = $2")) {
        list = list.filter((o) => o.status === values[1]);
      }
      const limit = Number(values[values.length - 2]);
      const offset = Number(values[values.length - 1]);
      return out(
        list.slice(offset, offset + limit).map((o) => ({
          ...o,
          restaurant_name: restById(o.restaurant_id)?.name ?? null,
        }))
      );
    }
    if (sql.startsWith("SELECT o.id, o.user_id, o.address_id, o.restaurant_id, r.name AS restaurant_name")) {
      const o = orders.get(String(values[0]));
      if (!o || o.user_id !== String(values[1])) return out([]);
      return out([{ ...o, restaurant_name: restById(o.restaurant_id)?.name ?? null }]);
    }
    if (sql.startsWith("SELECT id, status FROM orders WHERE id = $1 AND user_id = $2")) {
      const o = orders.get(String(values[0]));
      if (!o || o.user_id !== String(values[1])) return out([]);
      return out([{ id: o.id, status: o.status }]);
    }
    if (sql.startsWith("UPDATE orders SET status =")) {
      const o = orders.get(String(values[0]));
      if (!o || o.user_id !== String(values[1])) return out([], 0);
      const next: OrderStatus = sql.includes("'CANCELLED'::order_status")
        ? "CANCELLED"
        : (values[2] as OrderStatus);
      if (o.status === next) return out([], 1);
      if (o.status === "DELIVERED" || o.status === "CANCELLED") {
        throw new Error(`Order ${o.id} is terminal`);
      }
      const valid =
        next === "CANCELLED" ||
        (o.status === "PLACED" && next === "ACCEPTED") ||
        (o.status === "ACCEPTED" && next === "PREPARING") ||
        (o.status === "PREPARING" && next === "OUT_FOR_DELIVERY") ||
        (o.status === "OUT_FOR_DELIVERY" && next === "DELIVERED");
      if (!valid) {
        throw new Error(`Invalid order status transition from ${o.status} to ${next}`);
      }
      o.status = next;
      o.updated_at = new Date();
      return out([], 1);
    }
    if (sql.startsWith("SELECT order_id, dish_id, restaurant_id, dish_name_snapshot")) {
      const ids = new Set(values[0] as string[]);
      return out(orderItems.filter((oi) => ids.has(oi.order_id)));
    }

    throw new Error(`MockDb unhandled SQL: ${sql}`);
  }

  function filterRestaurants(sql: string, values: unknown[]): MockRestaurant[] {
    let list = [...restaurants];
    const cityMatch = sql.match(/LOWER\(r\.city\) = LOWER\(\$(\d+)\)/);
    if (cityMatch) {
      const city = String(values[Number(cityMatch[1]) - 1]).toLowerCase();
      list = list.filter((r) => r.city.toLowerCase() === city);
    }
    const openMatch = sql.match(/r\.is_open = \$(\d+)/);
    if (openMatch) {
      const isOpen = Boolean(values[Number(openMatch[1]) - 1]);
      list = list.filter((r) => r.is_open === isOpen);
    }
    const ratingMatch = sql.match(/r\.rating >= \$(\d+)/);
    if (ratingMatch) {
      const minRating = Number(values[Number(ratingMatch[1]) - 1]);
      list = list.filter((r) => r.rating >= minRating);
    }
    const priceBandMatch = sql.match(/r\.price_band <= \$(\d+)/);
    if (priceBandMatch) {
      const maxBand = Number(values[Number(priceBandMatch[1]) - 1]);
      list = list.filter((r) => r.price_band <= maxBand);
    }
    if (sql.includes("EXISTS (SELECT 1 FROM dishes d WHERE")) {
      const allergenMatch = sql.match(/da\.allergen_code = ANY\(\$(\d+)::text\[\]\)/);
      const excluded = allergenMatch ? new Set(values[Number(allergenMatch[1]) - 1] as string[]) : new Set<string>();
      list = list.filter((r) =>
        dishes.some((d) => {
          if (d.restaurant_id !== r.id) return false;
          if (sql.includes("d.veg_type = 'veg' AND d.jain_friendly = true")) {
            if (!(d.veg_type === "veg" && d.jain_friendly)) return false;
          } else if (sql.includes("d.veg_type = 'veg'")) {
            if (d.veg_type !== "veg") return false;
          }
          if (d.allergens.some((a) => excluded.has(a))) return false;
          return true;
        })
      );
    }
    return list;
  }

  const client: DbClient = {
    query: execute,
    release: () => {},
  };

  const pool: DbPool = {
    query: execute,
    connect: async () => client,
    end: async () => {},
  };

  return { pool, confirmations, tokens };
}

describe("Twiggy Genie Commerce API integration", () => {
  it("supports signup, login, bearer auth, logout, profile, and addresses", async () => {
    const { pool } = createMockDb();
    const app = createApp(pool);

    // Protected route rejects missing token
    const unauth = await request(app).get("/api/profile");
    assert.equal(unauth.status, 401);

    // Signup
    const signup = await request(app).post("/api/auth/signup").send({
      email: "User@Example.com",
      password: "Password123!",
      diet: "veg",
      city: "Bengaluru",
      budgetInr: 400,
      allergens: ["peanut"],
    });
    assert.equal(signup.status, 201);
    assert.ok(signup.body.token.startsWith("tg_"));
    assert.equal(signup.body.user.email, "user@example.com");
    assert.deepEqual(signup.body.profile.allergens, ["peanut"]);

    const token = signup.body.token;

    // Duplicate signup blocked
    const dup = await request(app).post("/api/auth/signup").send({
      email: "user@example.com",
      password: "Password123!",
    });
    assert.equal(dup.status, 409);

    // Wrong password rejected
    const badLogin = await request(app).post("/api/auth/login").send({
      email: "user@example.com",
      password: "wrong",
    });
    assert.equal(badLogin.status, 401);

    // Update profile & allergens
    const updatedProfile = await request(app)
      .patch("/api/profile")
      .set("Authorization", `Bearer ${token}`)
      .send({ diet: "jain", budgetInr: 350, allergens: ["peanut", "dairy"] });
    assert.equal(updatedProfile.status, 200);
    assert.equal(updatedProfile.body.diet, "jain");
    assert.equal(updatedProfile.body.budgetInr, 350);
    assert.deepEqual(updatedProfile.body.allergens, ["dairy", "peanut"]);

    // Create, list, update, delete address
    const addr = await request(app)
      .post("/api/addresses")
      .set("Authorization", `Bearer ${token}`)
      .send({
        label: "Home",
        line1: "12 MG Road",
        city: "Bengaluru",
        latitude: 12.9716,
        longitude: 77.5946,
      });
    assert.equal(addr.status, 201);
    const addrId = addr.body.id;

    const addrList = await request(app)
      .get("/api/addresses")
      .set("Authorization", `Bearer ${token}`);
    assert.equal(addrList.status, 200);
    assert.equal(addrList.body.addresses.length, 1);

    const addrPatch = await request(app)
      .patch(`/api/addresses/${addrId}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ label: "Office" });
    assert.equal(addrPatch.status, 200);
    assert.equal(addrPatch.body.label, "Office");

    const addrDel = await request(app)
      .delete(`/api/addresses/${addrId}`)
      .set("Authorization", `Bearer ${token}`);
    assert.equal(addrDel.status, 204);

    // Logout revokes token
    const logout = await request(app)
      .post("/api/auth/logout")
      .set("Authorization", `Bearer ${token}`);
    assert.equal(logout.status, 200);

    const afterLogout = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);
    assert.equal(afterLogout.status, 401);

    // Login issues new working token
    const login = await request(app).post("/api/auth/login").send({
      email: "user@example.com",
      password: "Password123!",
    });
    assert.equal(login.status, 200);
    const me = await request(app)
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${login.body.token}`);
    assert.equal(me.status, 200);
    assert.equal(me.body.profile.diet, "jain");
  });

  it("filters restaurants and menus by city, diet, allergen, rating, and price", async () => {
    const { pool } = createMockDb();
    const app = createApp(pool);

    const res = await request(app)
      .get("/api/restaurants")
      .query({ city: "Bengaluru", diet: "jain", excludeAllergens: "peanut", isOpen: "true" });
    assert.equal(res.status, 200);
    assert.equal(res.body.restaurants.length, 1);
    assert.equal(res.body.restaurants[0].id, "R001");

    const menu = await request(app)
      .get("/api/restaurants/R001/menu")
      .query({ diet: "veg", excludeAllergens: "peanut" });
    assert.equal(menu.status, 200);
    assert.equal(menu.body.dishes.length, 1);
    assert.equal(menu.body.dishes[0].id, "D0001");

    const badAllergen = await request(app)
      .get("/api/restaurants")
      .query({ excludeAllergens: "unknown_allergen" });
    assert.equal(badAllergen.status, 400);

    const missing = await request(app).get("/api/restaurants/R999/menu");
    assert.equal(missing.status, 404);
  });

  it("handles cart rules, preview confirmation, place_order, expiry, reuse, cart change, and tracking/simulation", async () => {
    const { pool, confirmations } = createMockDb();
    const app = createApp(pool);

    const signup = await request(app).post("/api/auth/signup").send({
      email: "buyer@example.com",
      password: "Password123!",
      diet: "veg",
      city: "Bengaluru",
      budgetInr: 400,
      allergens: ["peanut"],
    });
    const token = signup.body.token;
    const auth = { Authorization: `Bearer ${token}` };

    const addrRes = await request(app).post("/api/addresses").set(auth).send({
      line1: "42 Indiranagar",
      city: "Bengaluru",
      latitude: 12.9784,
      longitude: 77.6408,
    });
    const addressId = addrRes.body.id;

    // Closed restaurant rejected
    const closedAdd = await request(app)
      .post("/api/cart/items")
      .set(auth)
      .send({ dishId: "D0301", quantity: 1 });
    assert.equal(closedAdd.status, 409);
    assert.equal(closedAdd.body.error.code, "RESTAURANT_CLOSED");

    // Add valid item
    const add1 = await request(app)
      .post("/api/cart/items")
      .set(auth)
      .send({ dishId: "D0001", quantity: 2 });
    assert.equal(add1.status, 201);
    assert.equal(add1.body.subtotalInr, 300);

    // Cross-restaurant item blocked without replaceCart
    const cross = await request(app)
      .post("/api/cart/items")
      .set(auth)
      .send({ dishId: "D0026", quantity: 1 });
    assert.equal(cross.status, 409);
    assert.equal(cross.body.error.code, "CART_RESTAURANT_MISMATCH");

    // Preview order
    const preview1 = await request(app)
      .post("/api/orders/preview")
      .set(auth)
      .send({ addressId });
    assert.equal(preview1.status, 200);
    assert.ok(preview1.body.confirmationId.startsWith("cfg_"));
    assert.equal(preview1.body.totalInr, 300);
    assert.equal(preview1.body.safetyChecks.dietOk, true);
    assert.equal(preview1.body.safetyChecks.allergenOk, true);

    // Mutate cart after preview -> old confirmation rejected
    await request(app)
      .patch("/api/cart/items/D0001")
      .set(auth)
      .send({ quantity: 1 });
    const stalePlace = await request(app)
      .post("/api/orders")
      .set(auth)
      .send({ confirmationId: preview1.body.confirmationId });
    assert.equal(stalePlace.status, 409);
    assert.equal(stalePlace.body.error.code, "CART_CHANGED");

    // New preview with allergen + double-confirm (> 2000) safety flags surfaced
    await request(app)
      .post("/api/cart/items")
      .set(auth)
      .send({ dishId: "D0002", quantity: 1 });
    await request(app)
      .patch("/api/cart/items/D0001")
      .set(auth)
      .send({ quantity: 15 });
    const previewFlagged = await request(app)
      .post("/api/orders/preview")
      .set(auth)
      .send({ addressId });
    assert.equal(previewFlagged.status, 200);
    assert.equal(previewFlagged.body.safetyChecks.allergenOk, false);
    assert.equal(previewFlagged.body.safetyChecks.requiresDoubleConfirmation, true);

    // Expire confirmation manually -> rejected with 410
    confirmations[confirmations.length - 1].expires_at = new Date(Date.now() - 1000);
    const expiredPlace = await request(app)
      .post("/api/orders")
      .set(auth)
      .send({ confirmationId: previewFlagged.body.confirmationId });
    assert.equal(expiredPlace.status, 410);
    assert.equal(expiredPlace.body.error.code, "CONFIRMATION_EXPIRED");

    // Remove peanut dish, reduce qty, preview & place valid order
    await request(app).delete("/api/cart/items/D0002").set(auth);
    await request(app).patch("/api/cart/items/D0001").set(auth).send({ quantity: 2 });

    const previewOk = await request(app)
      .post("/api/orders/preview")
      .set(auth)
      .send({ addressId });
    assert.equal(previewOk.status, 200);

    const placed = await request(app)
      .post("/api/orders")
      .set(auth)
      .send({ confirmationId: previewOk.body.confirmationId });
    assert.equal(placed.status, 201);
    assert.equal(placed.body.status, "PLACED");
    assert.equal(placed.body.totalInr, 300);
    const orderId = placed.body.id;

    // Reusing confirmation fails with 409
    const reused = await request(app)
      .post("/api/orders")
      .set(auth)
      .send({ confirmationId: previewOk.body.confirmationId });
    assert.equal(reused.status, 409);
    assert.equal(reused.body.error.code, "CONFIRMATION_ALREADY_USED");

    // Simulate status progression
    const s1 = await request(app).post(`/api/orders/${orderId}/simulate`).set(auth).send({});
    assert.equal(s1.status, 200);
    assert.equal(s1.body.status, "ACCEPTED");

    // Invalid jump rejected
    const badJump = await request(app)
      .post(`/api/orders/${orderId}/simulate`)
      .set(auth)
      .send({ status: "DELIVERED" });
    assert.equal(badJump.status, 409);
    assert.equal(badJump.body.error.code, "INVALID_STATUS_TRANSITION");

    // Cancel succeeds
    const cancelled = await request(app).post(`/api/orders/${orderId}/cancel`).set(auth);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, "CANCELLED");

    // Terminal order cannot simulate further
    const afterCancel = await request(app)
      .post(`/api/orders/${orderId}/simulate`)
      .set(auth)
      .send({});
    assert.equal(afterCancel.status, 409);
    assert.equal(afterCancel.body.error.code, "ORDER_TERMINAL");

    // Tracking & list
    const list = await request(app).get("/api/orders").set(auth);
    assert.equal(list.status, 200);
    assert.equal(list.body.orders.length, 1);

    const tracked = await request(app).get(`/api/orders/${orderId}`).set(auth);
    assert.equal(tracked.status, 200);
    assert.equal(tracked.body.status, "CANCELLED");
  });
});
