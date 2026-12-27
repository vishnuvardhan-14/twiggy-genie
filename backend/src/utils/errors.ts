export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: unknown
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function isPgError(
  err: unknown
): err is { code?: string; message?: string; detail?: string; constraint?: string } {
  return typeof err === "object" && err !== null && "message" in err;
}
