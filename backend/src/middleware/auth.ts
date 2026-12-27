import { NextFunction, Request, Response } from "express";
import type { DbPool } from "../db/types";
import { sha256Buffer } from "../utils/crypto";
import { AppError } from "../utils/errors";

export interface AuthenticatedUser {
  id: string;
  email: string | null;
  tokenHash: Buffer;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader) return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

interface TokenUserRow {
  user_id: string;
  email: string | null;
}

export function createAuthMiddleware(db: DbPool) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawToken = extractBearerToken(req.headers.authorization);
      if (!rawToken) {
        throw new AppError(401, "UNAUTHORIZED", "Missing or malformed Authorization Bearer token");
      }

      const tokenHash = sha256Buffer(rawToken);
      const result = await db.query<TokenUserRow>(
        `SELECT t.user_id, u.email
           FROM api_tokens t
           JOIN users u ON u.id = t.user_id
          WHERE t.token_hash = $1
            AND t.revoked_at IS NULL
            AND t.expires_at > now()`,
        [tokenHash]
      );

      const row = result.rows[0];
      if (!row) {
        throw new AppError(401, "UNAUTHORIZED", "Invalid, expired, or revoked API token");
      }

      // Record last use without risking check violation on clock skew.
      await db.query(
        `UPDATE api_tokens
            SET last_used_at = GREATEST(now(), created_at)
          WHERE token_hash = $1`,
        [tokenHash]
      );

      req.user = {
        id: row.user_id,
        email: row.email,
        tokenHash,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}
