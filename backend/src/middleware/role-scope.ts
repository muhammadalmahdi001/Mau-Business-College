import type { NextFunction, Request, Response } from "express";
import { verifyAccessToken } from "../lib/jwt-claims.js";
import { JWT_SECRET } from "./auth.js";
import { roleAllowedForScope } from "../lib/role-scope-rules.js";
import { observerPathAllowed } from "../lib/a37-iam-rules.js"; // A37 IAM009

export { roleAllowedForScope };

/** Role-scoped API guard so a broad authenticated route cannot cross departments. */
export function enforceRoleScope(req: Request, res: Response, next: NextFunction) {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) return next();

  try {
    const payload = verifyAccessToken(authorization.slice(7), JWT_SECRET) as { role?: string };
    if (!payload.role) return next();
    if (payload.role === "OBSERVER" && !observerPathAllowed(req.method, req.path))
      return res
        .status(403)
        .json({ message: "Observer accounts are read-only and can only open the observer pages." }); // A37 IAM009
    if (!roleAllowedForScope(payload.role, req.path)) {
      return res
        .status(403)
        .json({ message: "Your assigned role does not have access to this department." });
    }
  } catch {
    // Individual protected routes return the usual invalid-token response.
  }
  return next();
}
