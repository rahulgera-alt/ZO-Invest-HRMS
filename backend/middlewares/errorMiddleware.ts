import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { env } from "../config/env";
import { ApiError } from "../utils/ApiError";

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({
    succeeded: false,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
    errors: [`Route not found: ${req.method} ${req.originalUrl}`],
    code: "NOT_FOUND",
  });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ApiError) {
    return res.status(err.statusCode).json({
      succeeded: false,
      message: err.message,
      errors: [err.message],
      code: err.code,
      ...(err.details ? { details: err.details } : {}),
    });
  }

  if (err instanceof ZodError) {
    const issues = err.issues.map((i) => `${i.path.join(".") || "body"}: ${i.message}`);
    return res.status(400).json({
      succeeded: false,
      message: issues.join("; "),
      errors: issues,
      code: "VALIDATION_ERROR",
    });
  }

  const mongoErr = err as { code?: number; keyValue?: Record<string, unknown>; name?: string; message?: string };
  if (mongoErr?.code === 11000) {
    const field = Object.keys(mongoErr.keyValue ?? {}).join(", ") || "record";
    return res.status(409).json({
      succeeded: false,
      message: `Duplicate value for ${field}.`,
      errors: [`Duplicate value for ${field}.`],
      code: "DUPLICATE_KEY",
    });
  }

  if (!env.isTest) {
    console.error("[error]", env.isProd ? (mongoErr?.name ?? "Error") : err);
  }
  return res.status(500).json({
    succeeded: false,
    message: "Internal server error.",
    errors: ["Internal server error."],
    code: "INTERNAL_ERROR",
  });
}
