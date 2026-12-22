import type { NextFunction, Request, Response } from "express";
import { verifyAccessToken } from "../lib/jwt-claims.js";
import { JWT_SECRET } from "./auth.js";
import { roleAllowedForAnyScope, roleAllowedForScope } from "../lib/role-scope-rules.js";
import { observerPathAllowed } from "../lib/a37-iam-rules.js"; // A37 IAM009
import { getActiveUserRoleGrants } from "../lib/user-role-grants.js";
import { apiPermissionKey, deniedApiPermission } from "../lib/user-access.js";

export { roleAllowedForScope };

/** Role-scoped API guard so a broad authenticated route cannot cross departments. */
export async function enforceRoleScope(req: Request, res: Response, next: NextFunction) {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) return next();

  let payload: { sub?: string; role?: string };
  try {
    payload = verifyAccessToken(authorization.slice(7), JWT_SECRET) as {
      sub?: string;
      role?: string;
    };
  } catch {
    return next();
  }
  if (!payload.role) return next();
  if (payload.role === "OBSERVER" && !observerPathAllowed(req.method, req.path))
    return res
      .status(403)
      .json({ message: "Observer accounts are read-only and can only open the observer pages." }); // A37 IAM009

  try {
    if (
      payload.sub &&
      (await deniedApiPermission(payload.sub, req.method, req.originalUrl))
    ) {
      return res.status(403).json({ message: "This API permission has been removed from your account." });
    }
    if (!roleAllowedForScope(payload.role, req.path)) {
      if (!payload.sub) {
        return res
          .status(403)
          .json({ message: "Your assigned role does not have access to this department." });
      }
      const grants = await getActiveUserRoleGrants(payload.sub);
      const operation = apiPermissionKey(req.method, req.originalUrl);
      const scopedRoles = operation
        ? grants
            .filter((grant) => grant.apiPermissions.includes(operation))
            .map((grant) => grant.role)
        : [];
      if (!roleAllowedForAnyScope(scopedRoles, req.path)) {
        return res
          .status(403)
          .json({ message: "Your assigned role does not have access to this department." });
      }
    }
    return next();
  } catch (error) {
    return next(error);
  }
}
