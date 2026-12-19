import type { NextFunction, Response } from "express";
import { prisma } from "./prisma.js";
import { decideStrict, parsePermission, type Decision } from "./authz-core.js";
import type { AuthedRequest } from "../middleware/auth.js";

// A1 — IAM-001: strict (deny-by-default) permission resolver backed by the existing RolePermission table.
// No schema change. Existing restriction rows (isGranted=false) keep their meaning; a row with
// isGranted=true now acts as an explicit grant for strict permissions only.
export async function hasStrictPermission(roleName: string, permission: string): Promise<Decision> {
  const p = parsePermission(permission);
  if (!p) return decideStrict(permission, []);
  const rows = await prisma.rolePermission.findMany({
    where: { roleName, resourceType: p.resourceType, action: p.action },
    select: { isGranted: true },
  });
  return decideStrict(permission, rows);
}

/** Route guard: denies unless an explicit grant exists for the caller's role. SUPER_ADMIN is NOT exempt. */
export function requirePermission(permission: string) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ message: "Not authenticated." });
    try {
      const d = await hasStrictPermission(req.user.role, permission);
      if (!d.allowed) {
        console.warn(
          JSON.stringify({
            event: "authz.denied",
            permission,
            role: req.user.role,
            userId: req.user.id,
            reason: d.reason,
          }),
        );
        return res.status(403).json({ message: "You don't have permission to do that." });
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
