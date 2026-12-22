import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { verifyAccessToken } from "../lib/jwt-claims.js";
import { resolveJwtSecret } from "../lib/jwt-secret.js";
import {
  firstAuthorizedGrantRole,
  getActiveUserRoleGrants,
} from "../lib/user-role-grants.js";
import { apiPermissionKey } from "../lib/user-access.js";

export type AuthedRequest = Request & {
  user?: {
    id: string;
    role: string;
    primaryRole?: string;
    email: string;
    mustChangePassword?: boolean;
  };
};

// Batch 66 — throws in production when JWT_SECRET is missing or a placeholder (lib/jwt-secret.ts).
const JWT_SECRET = resolveJwtSecret();

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Missing or malformed Authorization header." });
  }
  const token = header.slice("Bearer ".length);
  try {
    // A1 (SG-002, IAM-036): algorithm pinned to HS256 (the jsonwebtoken default for string secrets).
    const payload = verifyAccessToken(token, JWT_SECRET) as unknown as {
      sub: string;
      role: string;
      email: string;
      mustChangePassword?: boolean;
    };
    req.user = {
      id: payload.sub,
      role: payload.role,
      primaryRole: payload.role,
      email: payload.email,
      mustChangePassword: payload.mustChangePassword,
    };
    if (payload.mustChangePassword && req.path !== "/change-password" && req.path !== "/logout") {
      return res
        .status(403)
        .json({
          message: "Change your temporary password before continuing.",
          code: "PASSWORD_CHANGE_REQUIRED",
        });
    }
    next();
  } catch {
    return res.status(401).json({ message: "Invalid or expired token." });
  }
}

export function requireRole(...roles: string[]) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ message: "Not authenticated." });
    if (roles.includes(req.user.role)) return next();
    try {
      const grants = await getActiveUserRoleGrants(req.user.id);
      const grantRole = firstAuthorizedGrantRole(
        roles,
        grants,
        new Date(),
        apiPermissionKey(req.method, req.originalUrl),
      );
      if (!grantRole) {
        return res.status(403).json({ message: "You don't have permission to do that." });
      }
      req.user.role = grantRole;
      return next();
    } catch (error) {
      return next(error);
    }
  };
}

export { JWT_SECRET };
