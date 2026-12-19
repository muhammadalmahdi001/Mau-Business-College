import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "PTL-206",
  lab: "PTLLAB",
  title: "Session revocation list: jti denylist with expiry pruning and bulk logout by user",
  summary:
    "Keeps a persisted list of revoked token identifiers (jti) so a stolen or logged-out token stops working before it expires: revokes single tokens or every token of a user issued before a cut-off, checks incoming tokens against the list and their own expiry, and prunes entries once the token would have expired anyway to keep the list small.",
  actor: "admin",
  stateful: true,
  fields: [
    f("now", "text", "2026-10-30T10:00:00Z"),
    f("revoke", "json", [
      { jti: "tok-1001", user: "student1", exp: "2026-10-30T18:00:00Z", reason: "logout" },
    ]),
    f("revokeAllForUser", "json", [
      { user: "student2", issuedBefore: "2026-10-30T09:30:00Z", reason: "password reset" },
    ]),
    f("check", "json", [
      {
        jti: "tok-1001",
        user: "student1",
        iat: "2026-10-30T08:00:00Z",
        exp: "2026-10-30T18:00:00Z",
      },
      {
        jti: "tok-2002",
        user: "student2",
        iat: "2026-10-30T09:00:00Z",
        exp: "2026-10-30T17:00:00Z",
      },
      {
        jti: "tok-2003",
        user: "student2",
        iat: "2026-10-30T09:45:00Z",
        exp: "2026-10-30T17:45:00Z",
      },
      {
        jti: "tok-3001",
        user: "trainer1",
        iat: "2026-10-29T06:00:00Z",
        exp: "2026-10-30T06:00:00Z",
      },
      {
        jti: "tok-4001",
        user: "student3",
        iat: "2026-10-30T08:00:00Z",
        exp: "2026-10-30T16:00:00Z",
      },
    ]),
  ],
  run(i, ctx) {
    const now = Date.parse(i.now);
    need(!isNaN(now), "now must be a valid date-time");
    const R = ctx.sys.get("revoked") || { jti: {}, users: {} };
    for (const r of i.revoke) {
      const exp = Date.parse(r.exp);
      need(r.jti && !isNaN(exp), "revoke: jti and a valid exp required");
      R.jti[r.jti] = { user: r.user, exp, reason: r.reason || "unspecified", at: now };
    }
    for (const r of i.revokeAllForUser) {
      const t = Date.parse(r.issuedBefore);
      need(r.user && !isNaN(t), "revokeAllForUser: user and issuedBefore required");
      R.users[r.user] = {
        before: Math.max(t, R.users[r.user]?.before || 0),
        reason: r.reason || "unspecified",
        at: now,
      };
      ctx.audit("session.revoke-all", r.user, { reason: r.reason });
    }
    const pruned = [];
    for (const [j, v] of Object.entries(R.jti))
      if (v.exp < now) {
        delete R.jti[j];
        pruned.push(j);
      }
    ctx.sys.put("revoked", R);
    const results = i.check.map((t) => {
      const iat = Date.parse(t.iat),
        exp = Date.parse(t.exp);
      need(t.jti && !isNaN(iat) && !isNaN(exp), "check: jti, iat and exp required");
      let verdict = "VALID",
        why = "not revoked and not expired";
      if (exp <= now) {
        verdict = "EXPIRED";
        why = `expired ${Math.round((now - exp) / 60000)} min ago`;
      } else if (R.jti[t.jti]) {
        verdict = "REVOKED";
        why = `jti revoked (${R.jti[t.jti].reason})`;
      } else if (R.users[t.user] && iat < R.users[t.user].before) {
        verdict = "REVOKED";
        why = `issued before the ${R.users[t.user].reason} cut-off ${new Date(R.users[t.user].before).toISOString()}`;
      }
      return { jti: t.jti, user: t.user, verdict, why };
    });
    return {
      revokedJtiCount: Object.keys(R.jti).length,
      usersWithCutoff: Object.keys(R.users).length,
      prunedExpiredEntries: pruned,
      results,
      accepted: results.filter((r) => r.verdict === "VALID").length,
      rejected: results.filter((r) => r.verdict !== "VALID").length,
      note: "The list only needs to hold tokens that have not yet expired, so it stays small. Short token lifetimes plus a denylist give near-instant logout without a database lookup on every request for most users.",
    };
  },
});
