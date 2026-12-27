import { NextFunction, Request, Response } from "express";
import { AppError, isPgError } from "../utils/errors";

function mapPgError(err: { code?: string; message?: string }): AppError | null {
  const message = err.message ?? "";

  if (message.includes("Confirmation not found") || message.includes("Confirmation does not exist")) {
    return new AppError(404, "CONFIRMATION_NOT_FOUND", "Order confirmation ID was not found");
  }
  if (message.includes("Confirmation has already been used")) {
    return new AppError(409, "CONFIRMATION_ALREADY_USED", "Order confirmation ID has already been used");
  }
  if (message.includes("Confirmation has expired")) {
    return new AppError(410, "CONFIRMATION_EXPIRED", "Order confirmation ID has expired; please preview your order again");
  }
  if (message.includes("Cart changed after preview") || message.includes("Confirmation cart restaurant mismatch")) {
    return new AppError(409, "CART_CHANGED", "Cart changed after preview; please generate a new order preview");
  }
  if (message.includes("Cart is not active") || message.includes("Confirmation cart is not active")) {
    return new AppError(409, "CART_NOT_ACTIVE", "Cart is no longer active");
  }
  if (message.includes("is closed")) {
    return new AppError(409, "RESTAURANT_CLOSED", "Restaurant is currently closed and cannot accept orders");
  }
  if (message.includes("Cannot place an empty cart")) {
    return new AppError(400, "CART_EMPTY", "Cannot place an order with an empty cart");
  }
  if (message.includes("cannot change restaurants") || message.includes("does not match cart restaurant")) {
    return new AppError(
      409,
      "CART_RESTAURANT_MISMATCH",
      "A cart can only contain dishes from one restaurant"
    );
  }
  if (message.includes("is terminal")) {
    return new AppError(409, "ORDER_TERMINAL", "Order is already in a terminal status and cannot be updated");
  }
  if (message.includes("Invalid order status transition")) {
    return new AppError(409, "INVALID_STATUS_TRANSITION", message);
  }

  switch (err.code) {
    case "23505":
      return new AppError(409, "CONFLICT", "Resource already exists");
    case "23503":
      return new AppError(400, "INVALID_REFERENCE", "Referenced resource does not exist");
    case "23514":
      return new AppError(400, "CONSTRAINT_VIOLATION", "Request violated a database constraint");
    case "22P02":
      return new AppError(400, "INVALID_INPUT", "Invalid input format");
    default:
      return null;
  }
}

export function notFoundHandler(_req: Request, res: Response): void {
  res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: "Endpoint not found",
    },
  });
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
    });
    return;
  }

  // Handle malformed JSON bodies from express.json()
  if (
    err instanceof SyntaxError &&
    typeof err === "object" &&
    err !== null &&
    "status" in err &&
    (err as { status?: number }).status === 400
  ) {
    res.status(400).json({
      error: {
        code: "INVALID_JSON",
        message: "Malformed JSON request body",
      },
    });
    return;
  }

  if (isPgError(err)) {
    const mapped = mapPgError(err);
    if (mapped) {
      res.status(mapped.statusCode).json({
        error: {
          code: mapped.code,
          message: mapped.message,
        },
      });
      return;
    }
  }

  const message = err instanceof Error ? err.message : "Unknown error";
  console.error("Unhandled API error:", message);

  res.status(500).json({
    error: {
      code: "INTERNAL_ERROR",
      message: "An unexpected internal error occurred",
    },
  });
}
