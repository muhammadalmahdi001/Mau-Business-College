import { defineService, forbidden, needRt } from "../../core/service";
import { C } from "../../runtime/collections";
import type { Role } from "../../core/types";
/** Role-based access control against the configured permission matrix (POE-ADM-013). `check` answers one permission for the caller; `explain` lists every permission the caller's roles hold and which role supplies it; `require` throws 403 (used by other services through ctx). Unknown permissions are denied (default deny). */
type In =
  | { op: "check"; permission: string }
  | { op: "explain" }
  | { op: "require"; permission: string };
export function rolesFor(matrix: Record<string, Role[]>, permission: string): Role[] {
  return matrix[permission] ?? [];
}
export default defineService<In, any>(
  { code: "POE-SEC-002", name: "Enforce role-based access control", roles: "any" },
  (i, ctx) => {
    const rt = needRt(ctx);
    const matrix =
      rt.store.get<{ matrix: Record<string, Role[]> }>(C.config, "permissions")?.matrix ?? {};
    const mine = new Set<string>(ctx.actor.roles);
    if (i.op === "explain")
      return {
        permissions: Object.entries(matrix).map(([p, rs]) => ({
          permission: p,
          allowed: rs.some((r) => mine.has(r)),
          via: rs.filter((r) => mine.has(r)),
        })),
        configured: Object.keys(matrix).length > 0,
      };
    const via = rolesFor(matrix, i.permission).filter((r) => mine.has(r));
    const allowed = via.length > 0;
    if (i.op === "check") return { allowed, via, known: i.permission in matrix };
    if (!allowed) {
      rt.audit({
        actor: ctx.actor.id,
        action: "rbac.denied",
        entity: "permission",
        entityId: i.permission,
      });
      throw forbidden(`your role does not include '${i.permission}'`);
    }
    return { allowed: true, via };
  },
);
