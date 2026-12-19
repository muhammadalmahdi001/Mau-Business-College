import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
// RBAC with role inheritance, separation-of-duties conflicts, access decisions and least-privilege (unused permission) review.
export default svc({
  id: "CYB-110",
  lab: "CYBLAB",
  title: "RBAC access review: inheritance, separation of duties & least privilege",
  summary:
    "Resolves effective permissions through role inheritance, evaluates access requests, finds users who hold conflicting permissions (separation-of-duties violations) and permissions granted but never used in the usage log.",
  fields: [
    f("roles", "json", {
      clerk: { permissions: ["invoice.create", "invoice.view"] },
      accountant: { inherits: ["clerk"], permissions: ["invoice.approve", "payment.create"] },
      cashier: { permissions: ["payment.create", "payment.release"] },
      auditor: { permissions: ["invoice.view", "ledger.view"] },
    }),
    f("users", "json", {
      amina: ["accountant", "cashier"],
      brian: ["clerk"],
      carol: ["auditor", "clerk"],
    }),
    f("sod", "json", [
      ["invoice.create", "invoice.approve"],
      ["payment.create", "payment.release"],
    ]),
    f("requests", "json", [
      { user: "brian", permission: "invoice.approve" },
      { user: "amina", permission: "payment.release" },
      { user: "carol", permission: "ledger.view" },
    ]),
    f("usage", "json", {
      amina: ["invoice.approve", "payment.create"],
      brian: ["invoice.create"],
      carol: ["ledger.view"],
    }),
  ],
  run(i) {
    const R = i.roles,
      eff = (role, seen = new Set()) => {
        need(R[role], `unknown role "${role}"`);
        if (seen.has(role))
          throw Object.assign(new Error(`role inheritance cycle at ${role}`), { status: 422 });
        seen.add(role);
        return new Set([
          ...(R[role].permissions || []),
          ...(R[role].inherits || []).flatMap((p) => [...eff(p, new Set(seen))]),
        ]);
      },
      perms = Object.fromEntries(
        Object.entries(i.users).map(([u, rs]) => [u, new Set(rs.flatMap((r) => [...eff(r)]))]),
      ),
      sod = [];
    for (const [u, P] of Object.entries(perms))
      for (const [a, b] of i.sod)
        if (P.has(a) && P.has(b))
          sod.push({
            user: u,
            conflict: `${a} + ${b}`,
            via: i.users[u],
            risk: "One person can both initiate and approve/release: fraud risk",
            remedy: "Remove one role or require a compensating control (dual authorisation)",
          });
    const decisions = i.requests.map((r) => ({
        ...r,
        decision: perms[r.user]?.has(r.permission) ? "ALLOW" : "DENY",
        reason: !perms[r.user]
          ? "unknown user (default deny)"
          : perms[r.user].has(r.permission)
            ? "granted by role"
            : "no role grants it",
      })),
      unused = Object.entries(perms).map(([u, P]) => ({
        user: u,
        effective: P.size,
        unusedPermissions: [...P].filter((x) => !(i.usage[u] || []).includes(x)),
      })),
      over = unused.filter((x) => x.unusedPermissions.length);
    return {
      effectivePermissions: Object.fromEntries(
        Object.entries(perms).map(([u, P]) => [u, [...P].sort()]),
      ),
      decisions,
      sodViolations: sod,
      leastPrivilegeReview: over.map((x) => ({
        ...x,
        unusedPct: Math.round((x.unusedPermissions.length / x.effective) * 100),
      })),
      verdict: sod.length ? `FAIL: ${sod.length} separation-of-duties violation(s)` : "PASS",
      principle:
        "Grant by role, review quarterly, revoke what is unused, and never let one identity complete a whole sensitive transaction.",
    };
  },
});
