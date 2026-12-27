import type { DbPool } from "../db/types";
import { withTransaction } from "../db/pool";
import type { AllergenCode, ChallengeDiet } from "../utils/diet";
import { AppError } from "../utils/errors";

export interface UserProfileView {
  userId: string;
  email: string | null;
  diet: ChallengeDiet;
  city: string;
  budgetInr: number;
  allergens: AllergenCode[];
  updatedAt: string;
}

export interface UpdateProfileInput {
  diet?: ChallengeDiet;
  city?: string;
  budgetInr?: number;
  allergens?: AllergenCode[];
}

export interface AddressView {
  id: string;
  label: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string | null;
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  createdAt: string;
}

export interface CreateAddressInput {
  label?: string | null;
  line1: string;
  line2?: string | null;
  city: string;
  state?: string | null;
  postalCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

export interface UpdateAddressInput {
  label?: string | null;
  line1?: string;
  line2?: string | null;
  city?: string;
  state?: string | null;
  postalCode?: string | null;
  latitude?: number | null;
  longitude?: number | null;
}

interface ProfileJoinedRow {
  user_id: string;
  email: string | null;
  diet: ChallengeDiet;
  city: string;
  budget_inr: string | number;
  updated_at: Date | string;
}

interface AddressRow {
  id: string;
  label: string | null;
  line1: string;
  line2: string | null;
  city: string;
  state: string | null;
  postal_code: string | null;
  latitude: string | number | null;
  longitude: string | number | null;
  created_at: Date | string;
}

function mapAddress(row: AddressRow): AddressView {
  return {
    id: row.id,
    label: row.label,
    line1: row.line1,
    line2: row.line2,
    city: row.city,
    state: row.state,
    postalCode: row.postal_code,
    latitude: row.latitude === null ? null : Number(row.latitude),
    longitude: row.longitude === null ? null : Number(row.longitude),
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export async function getUserProfile(
  db: DbPool,
  userId: string
): Promise<UserProfileView> {
  const res = await db.query<ProfileJoinedRow>(
    `SELECT u.id AS user_id,
            u.email,
            p.diet,
            p.city,
            p.budget_inr,
            p.updated_at
       FROM users u
       LEFT JOIN user_profiles p ON p.user_id = u.id
      WHERE u.id = $1`,
    [userId]
  );

  const row = res.rows[0];
  if (!row) {
    throw new AppError(404, "USER_NOT_FOUND", "User not found");
  }

  const allergenRes = await db.query<{ allergen_code: AllergenCode }>(
    `SELECT allergen_code
       FROM user_allergens
      WHERE user_id = $1
      ORDER BY allergen_code`,
    [userId]
  );

  return {
    userId: row.user_id,
    email: row.email,
    diet: row.diet ?? "veg",
    city: row.city ?? "Bengaluru",
    budgetInr: row.budget_inr !== null && row.budget_inr !== undefined ? Number(row.budget_inr) : 500,
    allergens: allergenRes.rows.map((r) => r.allergen_code),
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

export async function updateUserProfile(
  db: DbPool,
  userId: string,
  input: UpdateProfileInput
): Promise<UserProfileView> {
  await withTransaction(db, async (client) => {
    const existingRes = await client.query<{
      diet: ChallengeDiet;
      city: string;
      budget_inr: string | number;
    }>(
      `SELECT diet, city, budget_inr
         FROM user_profiles
        WHERE user_id = $1
        FOR UPDATE`,
      [userId]
    );
    const current = existingRes.rows[0];

    const nextDiet: ChallengeDiet = input.diet ?? current?.diet ?? "veg";
    const nextCity = (input.city ?? current?.city ?? "Bengaluru").trim();
    const nextBudget =
      input.budgetInr ?? (current ? Number(current.budget_inr) : 500);

    if (current) {
      await client.query(
        `UPDATE user_profiles
            SET diet = $2::challenge_diet,
                city = $3,
                budget_inr = $4,
                updated_at = now()
          WHERE user_id = $1`,
        [userId, nextDiet, nextCity, nextBudget]
      );
    } else {
      await client.query(
        `INSERT INTO user_profiles (user_id, diet, city, budget_inr)
         VALUES ($1, $2::challenge_diet, $3, $4)`,
        [userId, nextDiet, nextCity, nextBudget]
      );
    }

    if (input.allergens !== undefined) {
      const uniqueAllergens = Array.from(new Set(input.allergens));
      await client.query(`DELETE FROM user_allergens WHERE user_id = $1`, [userId]);
      for (const code of uniqueAllergens) {
        await client.query(
          `INSERT INTO user_allergens (user_id, allergen_code)
           VALUES ($1, $2)
           ON CONFLICT (user_id, allergen_code) DO NOTHING`,
          [userId, code]
        );
      }
    }
  });

  return getUserProfile(db, userId);
}

export async function replaceUserAllergens(
  db: DbPool,
  userId: string,
  allergens: AllergenCode[]
): Promise<AllergenCode[]> {
  const uniqueAllergens = Array.from(new Set(allergens)).sort();
  await withTransaction(db, async (client) => {
    await client.query(`DELETE FROM user_allergens WHERE user_id = $1`, [userId]);
    for (const code of uniqueAllergens) {
      await client.query(
        `INSERT INTO user_allergens (user_id, allergen_code)
         VALUES ($1, $2)
         ON CONFLICT (user_id, allergen_code) DO NOTHING`,
        [userId, code]
      );
    }
  });
  return uniqueAllergens;
}

export async function listAddresses(
  db: DbPool,
  userId: string
): Promise<AddressView[]> {
  const res = await db.query<AddressRow>(
    `SELECT id, label, line1, line2, city, state, postal_code, latitude, longitude, created_at
       FROM addresses
      WHERE user_id = $1
      ORDER BY created_at DESC`,
    [userId]
  );
  return res.rows.map(mapAddress);
}

export async function createAddress(
  db: DbPool,
  userId: string,
  input: CreateAddressInput
): Promise<AddressView> {
  const res = await db.query<AddressRow>(
    `INSERT INTO addresses
       (user_id, label, line1, line2, city, state, postal_code, latitude, longitude)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     RETURNING id, label, line1, line2, city, state, postal_code, latitude, longitude, created_at`,
    [
      userId,
      input.label ?? null,
      input.line1.trim(),
      input.line2 ?? null,
      input.city.trim(),
      input.state ?? null,
      input.postalCode ?? null,
      input.latitude ?? null,
      input.longitude ?? null,
    ]
  );
  return mapAddress(res.rows[0]);
}

export async function updateAddress(
  db: DbPool,
  userId: string,
  addressId: string,
  input: UpdateAddressInput
): Promise<AddressView> {
  const existing = await db.query<AddressRow>(
    `SELECT id, label, line1, line2, city, state, postal_code, latitude, longitude, created_at
       FROM addresses
      WHERE id = $1 AND user_id = $2`,
    [addressId, userId]
  );
  const current = existing.rows[0];
  if (!current) {
    throw new AppError(404, "ADDRESS_NOT_FOUND", "Address not found");
  }

  const res = await db.query<AddressRow>(
    `UPDATE addresses
        SET label = $3,
            line1 = $4,
            line2 = $5,
            city = $6,
            state = $7,
            postal_code = $8,
            latitude = $9,
            longitude = $10
      WHERE id = $1 AND user_id = $2
      RETURNING id, label, line1, line2, city, state, postal_code, latitude, longitude, created_at`,
    [
      addressId,
      userId,
      input.label !== undefined ? input.label : current.label,
      input.line1 !== undefined ? input.line1.trim() : current.line1,
      input.line2 !== undefined ? input.line2 : current.line2,
      input.city !== undefined ? input.city.trim() : current.city,
      input.state !== undefined ? input.state : current.state,
      input.postalCode !== undefined ? input.postalCode : current.postal_code,
      input.latitude !== undefined ? input.latitude : current.latitude,
      input.longitude !== undefined ? input.longitude : current.longitude,
    ]
  );

  return mapAddress(res.rows[0]);
}

export async function deleteAddress(
  db: DbPool,
  userId: string,
  addressId: string
): Promise<void> {
  const res = await db.query<{ id: string }>(
    `DELETE FROM addresses
      WHERE id = $1 AND user_id = $2
      RETURNING id`,
    [addressId, userId]
  );
  if (res.rows.length === 0) {
    throw new AppError(404, "ADDRESS_NOT_FOUND", "Address not found");
  }
}
