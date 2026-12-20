import { defineService, ensure, needRt } from "../../core/service";
import { ALL_ROLES, type Role } from "../../core/types";
import { C } from "../../runtime/collections";
export type Matrix = Record<string, Role[]>;
/** Role-permission configuration layered on the host's authorization: you can only narrow or grant within the guard rails (e.g. students can never gain 'decide' or 'audit_read'; the last institution_admin cannot be removed). `diff` shows what a proposed matrix changes; `effective` answers "may role R do P". */
const FORBIDDEN: Record<string, Role[]> = {
  decide: ["student", "employer_rep", "attachment_supervisor"],
  audit_read: ["student", "employer_rep", "attachment_supervisor", "trainer"],
  config_write: [
    "student",
    "trainer",
    "internal_assessor",
    "employer_rep",
    "attachment_supervisor",
  ],
};
type In =
  | { op: "diff"; proposed: Matrix }
  | { op: "effective"; permission: string; role: Role }
  | { op: "apply"; proposed: Matrix; approvalId: string };
export default defineService<In, any>(
  {
    code: "POE-ADM-013",
    name: "Configure role permissions through existing authorization infrastructure",
    roles: ["institution_admin", "system_admin"],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const cur = rt.store.get<{ matrix: Matrix }>(C.config, "permissions")?.matrix ?? {};
    if (i.op === "effective")
      return {
        allowed: (cur[i.permission] ?? []).includes(i.role),
        configured: i.permission in cur,
      };
    const bad: string[] = [];
    for (const [perm, roles] of Object.entries(i.proposed)) {
      for (const r of roles) {
        if (!(ALL_ROLES as string[]).includes(r)) bad.push(`${perm}: unknown role ${r}`);
        if (FORBIDDEN[perm]?.includes(r)) bad.push(`${perm}: role ${r} may never hold this`);
      }
    }
    if (i.proposed.config_write && !i.proposed.config_write.includes("institution_admin"))
      bad.push("config_write: the institution_admin role cannot be removed");
    const diff: Array<{ permission: string; added: Role[]; removed: Role[] }> = [];
    for (const k of new Set([...Object.keys(cur), ...Object.keys(i.proposed)])) {
      const a = new Set(cur[k] ?? []);
      const b = new Set(i.proposed[k] ?? []);
      const added = [...b].filter((x) => !a.has(x));
      const removed = [...a].filter((x) => !b.has(x));
      if (added.length || removed.length) diff.push({ permission: k, added, removed });
    }
    if (i.op === "diff") return { valid: !bad.length, problems: bad, diff };
    ensure(!bad.length, bad.join("; "));
    const ap = rt.store.get<{ status: string; key: string; usedAt?: string }>(
      "admin.approvals",
      i.approvalId,
    );
    ensure(
      !!ap && ap.status === "approved" && ap.key === "permissions" && !ap.usedAt,
      'an approved request for "permissions" is needed (POE-ADM-020)',
    );
    rt.store.transaction((tx) => {
      tx.put(C.config, "permissions", {
        matrix: i.proposed,
        updatedAt: ctx.now().toISOString(),
        updatedBy: ctx.actor.id,
      });
      tx.put("admin.approvals", i.approvalId, { ...ap!, usedAt: ctx.now().toISOString() });
    });
    rt.audit({
      actor: ctx.actor.id,
      action: "permissions.changed",
      entity: "config",
      entityId: "permissions",
      data: { changes: diff.length },
    });
    return { applied: true, diff };
  },
);
