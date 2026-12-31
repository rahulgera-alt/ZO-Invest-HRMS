import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { Employee } from "../models/Employee";
import { User, type UserRole } from "../models/User";
import { ApiError } from "../utils/ApiError";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  employeeId?: string;
}

export interface AuthApiClient {
  clientId: string;
  name: string;
  scope: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      apiClient?: AuthApiClient;
    }
  }
}

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim() || null;
}

/** Protects Keka-compatible /api/v1/* endpoints using tokens issued by POST /connect/token. */
export function requireOAuthBearer(req: Request, _res: Response, next: NextFunction) {
  const token = extractBearer(req);
  if (!token) {
    return next(new ApiError(401, "Missing Authorization: Bearer token.", "UNAUTHORIZED"));
  }
  try {
    const payload = jwt.verify(token, env.oauthJwtSecret, { algorithms: ["HS256"] }) as {
      typ?: string;
      clientId?: string;
      name?: string;
      scope?: string;
    };
    if (payload.typ !== "oauth" || !payload.clientId) {
      return next(new ApiError(401, "Invalid OAuth token.", "UNAUTHORIZED"));
    }
    req.apiClient = {
      clientId: payload.clientId,
      name: payload.name ?? payload.clientId,
      scope: payload.scope ?? "kekaapi",
    };
    return next();
  } catch {
    return next(new ApiError(401, "Invalid or expired OAuth token.", "UNAUTHORIZED"));
  }
}

/** Protects HRMS /api/hrms/* endpoints with a user JWT issued by /api/hrms/auth/login. */
export async function requireUserJwt(req: Request, _res: Response, next: NextFunction) {
  const token = extractBearer(req);
  if (!token) {
    return next(new ApiError(401, "Authentication required.", "UNAUTHORIZED"));
  }
  try {
    const payload = jwt.verify(token, env.jwtAdminSecret, { algorithms: ["HS256"] }) as {
      typ?: string;
      sub?: string;
      email?: string;
      name?: string;
      role?: UserRole;
      employeeId?: string;
    };
    if (payload.typ !== "user" || !payload.sub || !payload.email || !payload.role) {
      return next(new ApiError(401, "Invalid session token.", "UNAUTHORIZED"));
    }

    const user = await User.findById(payload.sub)
      .select({ active: 1, role: 1, employeeId: 1, name: 1, email: 1 })
      .lean();
    if (!user || !user.active) {
      return next(new ApiError(401, "Account is inactive or no longer exists.", "UNAUTHORIZED"));
    }

    if (user.employeeId) {
      const emp = await Employee.findById(user.employeeId)
        .select({ employmentStatus: 1, hrmsStatus: 1 })
        .lean();
      if (emp && (emp.employmentStatus === 1 || emp.hrmsStatus === "exited")) {
        return next(new ApiError(403, "Account has exited.", "EXITED"));
      }
    }

    req.user = {
      id: String(user._id),
      email: user.email,
      name: user.name ?? user.email,
      role: user.role,
      employeeId: user.employeeId ? String(user.employeeId) : undefined,
    };
    return next();
  } catch {
    return next(new ApiError(401, "Invalid or expired session token.", "UNAUTHORIZED"));
  }
}

export function requireRoles(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new ApiError(401, "Authentication required.", "UNAUTHORIZED"));
    if (!roles.includes(req.user.role)) {
      return next(new ApiError(403, "Insufficient permissions.", "FORBIDDEN"));
    }
    return next();
  };
}
