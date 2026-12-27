import { NextFunction, Request, Response } from "express";
import {
  CommerceApiClient,
  CommerceApiError,
  VerifiedUser,
} from "../client/commerceApi";

export interface AuthenticatedMcpContext {
  bearerToken: string;
  user: VerifiedUser;
  profile: unknown;
  apiClient: CommerceApiClient;
}

declare global {
  namespace Express {
    interface Request {
      mcpAuth?: AuthenticatedMcpContext;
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

export interface BearerAuthMiddlewareOptions {
  commerceApiBaseUrl: string;
  requestTimeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Validates every MCP request against the Commerce API's bearer token auth (`GET /api/auth/me`)
 * and binds a per-request CommerceApiClient scoped strictly to that caller's token.
 */
export function createBearerAuthMiddleware(options: BearerAuthMiddlewareOptions) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const bearerToken = extractBearerToken(req.headers.authorization);
    if (!bearerToken) {
      res.status(401).json({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message: "Unauthorized: Missing or malformed Authorization Bearer token",
        },
        id: null,
      });
      return;
    }

    const apiClient = new CommerceApiClient({
      baseUrl: options.commerceApiBaseUrl,
      bearerToken,
      timeoutMs: options.requestTimeoutMs,
      fetchImpl: options.fetchImpl,
    });

    try {
      const verified = await apiClient.verifyAuth();
      req.mcpAuth = {
        bearerToken,
        user: verified.user,
        profile: verified.profile,
        apiClient,
      };
      next();
    } catch (err) {
      if (err instanceof CommerceApiError) {
        const status = err.statusCode === 401 || err.statusCode === 403 ? 401 : err.statusCode;
        res.status(status).json({
          jsonrpc: "2.0",
          error: {
            code: status === 401 ? -32001 : -32000,
            message:
              status === 401
                ? "Unauthorized: Invalid, expired, or revoked API token"
                : err.message,
          },
          id: null,
        });
        return;
      }

      res.status(500).json({
        jsonrpc: "2.0",
        error: {
          code: -32603,
          message: "Authentication check failed",
        },
        id: null,
      });
    }
  };
}
