import crypto from "crypto";
import { promisify } from "util";

const scryptAsync = promisify(crypto.scrypt);
const PASSWORD_PREFIX = "pw:scrypt:";
const SCRYPT_KEY_LENGTH = 64;

/**
 * Generates a salted scrypt password hash encoded as `pw:scrypt:<saltHex>:<hashHex>`.
 * Stored in `users.external_subject` so the existing 14-table schema stays untouched.
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = (await scryptAsync(password, salt, SCRYPT_KEY_LENGTH)) as Buffer;
  return `${PASSWORD_PREFIX}${salt}:${derived.toString("hex")}`;
}

export async function verifyPassword(
  password: string,
  storedValue: string | null | undefined
): Promise<boolean> {
  if (!storedValue || !storedValue.startsWith(PASSWORD_PREFIX)) {
    return false;
  }
  const rest = storedValue.slice(PASSWORD_PREFIX.length);
  const parts = rest.split(":");
  if (parts.length !== 2) return false;
  const [salt, hashHex] = parts;
  if (!salt || !hashHex || !/^[0-9a-f]+$/i.test(hashHex)) return false;

  const expected = Buffer.from(hashHex, "hex");
  const actual = (await scryptAsync(password, salt, expected.length)) as Buffer;
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

/**
 * Generates an opaque bearer token. Only its SHA-256 hash is persisted in `api_tokens`.
 */
export function generateOpaqueToken(prefix: string, byteLength = 32): string {
  return `${prefix}_${crypto.randomBytes(byteLength).toString("hex")}`;
}

/**
 * Computes a 32-byte SHA-256 digest suitable for `bytea` columns with length check = 32.
 */
export function sha256Buffer(value: string): Buffer {
  return crypto.createHash("sha256").update(value, "utf8").digest();
}

export interface FingerprintCartItem {
  dishId: string;
  quantity: number;
  unitPriceInr: number;
}

/**
 * Computes a deterministic SHA-256 fingerprint for cart contents so `place_order`
 * detects any cart modification or dish price change after order preview.
 */
export function computeCartFingerprint(
  restaurantId: string,
  items: FingerprintCartItem[]
): Buffer {
  const sorted = [...items]
    .sort((a, b) => a.dishId.localeCompare(b.dishId))
    .map((item) => ({
      dishId: item.dishId,
      quantity: item.quantity,
      unitPriceInr: Number(item.unitPriceInr),
    }));

  const canonical = JSON.stringify({ restaurantId, items: sorted });
  return sha256Buffer(canonical);
}
