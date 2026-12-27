import type { DbPool } from "../db/types";
import { withTransaction } from "../db/pool";
import {
  generateOpaqueToken,
  hashPassword,
  sha256Buffer,
  verifyPassword,
} from "../utils/crypto";
import type { AllergenCode, ChallengeDiet } from "../utils/diet";
import { AppError } from "../utils/errors";

export interface SignupInput {
  email: string;
  password: string;
  diet?: ChallengeDiet;
  city?: string;
  budgetInr?: number;
  allergens?: AllergenCode[];
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface AuthResult {
  token: string;
  expiresAt: string;
  user: {
    id: string;
    email: string;
    createdAt: string;
  };
  profile: {
    diet: ChallengeDiet;
    city: string;
    budgetInr: number;
    allergens: AllergenCode[];
  };
}

interface UserRow {
  id: string;
  email: string;
  external_subject: string | null;
  created_at: Date | string;
}

interface ProfileRow {
  diet: ChallengeDiet;
  city: string;
  budget_inr: string | number;
}

export async function signupUser(
  db: DbPool,
  input: SignupInput,
  tokenTtlSeconds: number
): Promise<AuthResult> {
  const email = input.email.trim().toLowerCase();
  const diet: ChallengeDiet = input.diet ?? "veg";
  const city = (input.city ?? "Bengaluru").trim();
  const budgetInr = input.budgetInr ?? 500;
  const allergens = Array.from(new Set(input.allergens ?? []));
  const passwordHash = await hashPassword(input.password);
  const rawToken = generateOpaqueToken("tg");
  const tokenHash = sha256Buffer(rawToken);

  return withTransaction(db, async (client) => {
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM users WHERE lower(email) = $1`,
      [email]
    );
    if (existing.rows.length > 0) {
      throw new AppError(409, "EMAIL_EXISTS", "An account with this email already exists");
    }

    const userRes = await client.query<UserRow>(
      `INSERT INTO users (external_subject, email)
       VALUES ($1, $2)
       RETURNING id, email, external_subject, created_at`,
      [passwordHash, email]
    );
    const user = userRes.rows[0];

    await client.query(
      `INSERT INTO user_profiles (user_id, diet, city, budget_inr)
       VALUES ($1, $2::challenge_diet, $3, $4)`,
      [user.id, diet, city, budgetInr]
    );

    for (const code of allergens) {
      await client.query(
        `INSERT INTO user_allergens (user_id, allergen_code)
         VALUES ($1, $2)
         ON CONFLICT (user_id, allergen_code) DO NOTHING`,
        [user.id, code]
      );
    }

    const tokenRes = await client.query<{ expires_at: Date | string }>(
      `INSERT INTO api_tokens (token_hash, user_id, expires_at)
       VALUES ($1, $2, now() + make_interval(secs => $3))
       RETURNING expires_at`,
      [tokenHash, user.id, tokenTtlSeconds]
    );

    return {
      token: rawToken,
      expiresAt: new Date(tokenRes.rows[0].expires_at).toISOString(),
      user: {
        id: user.id,
        email: user.email,
        createdAt: new Date(user.created_at).toISOString(),
      },
      profile: {
        diet,
        city,
        budgetInr,
        allergens,
      },
    };
  });
}

export async function loginUser(
  db: DbPool,
  input: LoginInput,
  tokenTtlSeconds: number
): Promise<AuthResult> {
  const email = input.email.trim().toLowerCase();

  const userRes = await db.query<UserRow>(
    `SELECT id, email, external_subject, created_at
       FROM users
      WHERE lower(email) = $1`,
    [email]
  );

  const user = userRes.rows[0];
  if (!user) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  const valid = await verifyPassword(input.password, user.external_subject);
  if (!valid) {
    throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }

  const rawToken = generateOpaqueToken("tg");
  const tokenHash = sha256Buffer(rawToken);

  const tokenRes = await db.query<{ expires_at: Date | string }>(
    `INSERT INTO api_tokens (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(secs => $3))
     RETURNING expires_at`,
    [tokenHash, user.id, tokenTtlSeconds]
  );

  const profileRes = await db.query<ProfileRow>(
    `SELECT diet, city, budget_inr
       FROM user_profiles
      WHERE user_id = $1`,
    [user.id]
  );
  const profileRow = profileRes.rows[0];

  const allergenRes = await db.query<{ allergen_code: AllergenCode }>(
    `SELECT allergen_code
       FROM user_allergens
      WHERE user_id = $1
      ORDER BY allergen_code`,
    [user.id]
  );

  return {
    token: rawToken,
    expiresAt: new Date(tokenRes.rows[0].expires_at).toISOString(),
    user: {
      id: user.id,
      email: user.email,
      createdAt: new Date(user.created_at).toISOString(),
    },
    profile: {
      diet: profileRow?.diet ?? "veg",
      city: profileRow?.city ?? "Bengaluru",
      budgetInr: profileRow ? Number(profileRow.budget_inr) : 500,
      allergens: allergenRes.rows.map((r) => r.allergen_code),
    },
  };
}

export async function logoutToken(db: DbPool, tokenHash: Buffer): Promise<void> {
  await db.query(
    `UPDATE api_tokens
        SET revoked_at = GREATEST(now(), created_at)
      WHERE token_hash = $1
        AND revoked_at IS NULL`,
    [tokenHash]
  );
}
