import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "AUT-209",
  lab: "AUTLAB",
  title:
    "Data-quality sweep: duplicate people, invalid IDs & emails, orphan workspaces and stale roster rows",
  summary:
    "Audits the portal directory and provisioned workspaces against explicit rules: malformed identifiers and email addresses, duplicate IDs and case-insensitive duplicate emails, users with an unknown role or cohort, provisioned workspaces whose person is no longer in the roster (orphans), and people active in the roster but never provisioned, then saves a dated report with a quality score.",
  actor: "admin",
  stateful: true,
  fields: [
    f("roster", "json", [], "empty = directory pushed by the portal"),
    f("validRoles", "json", ["student", "trainer", "admin"]),
    f("validCohorts", "json", [], "empty = any non-empty cohort"),
    f("idPattern", "text", "^[A-Za-z0-9._-]{3,32}$"),
  ],
  auto: { every: "1d", input: {} },
  run(i, ctx) {
    const dir = ctx.sys.get("directory"),
      users = i.roster.length ? i.roster : Object.values(dir?.users || {}),
      prov = ctx.sys.get("provisioned") || {};
    need(Array.isArray(users), "roster must be an array");
    let re;
    try {
      re = new RegExp(i.idPattern);
    } catch {
      need(false, "idPattern is not a valid regular expression");
    }
    const issues = [],
      add = (sev, rule, who, detail) => issues.push({ severity: sev, rule, who, detail }),
      ids = {},
      mails = {};
    for (const u of users) {
      if (!u.id || !re.test(String(u.id)))
        add("error", "invalid-id", u.id ?? "(none)", `does not match ${i.idPattern}`);
      ids[u.id] = (ids[u.id] || 0) + 1;
      if (u.email !== undefined) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(u.email))
          add("error", "invalid-email", u.id, `"${u.email}"`);
        else (mails[u.email.toLowerCase()] ||= []).push(u.id);
      }
      if (u.role && !i.validRoles.includes(u.role))
        add("error", "unknown-role", u.id, `"${u.role}"`);
      if (i.validCohorts.length && u.role === "student" && !i.validCohorts.includes(u.cohort))
        add("warning", "unknown-cohort", u.id, `"${u.cohort ?? ""}"`);
      if (u.role === "student" && !u.cohort)
        add("warning", "missing-cohort", u.id, "student without a cohort");
    }
    for (const [id, n] of Object.entries(ids))
      if (n > 1) add("error", "duplicate-id", id, `${n} rows share this id`);
    for (const [m, who] of Object.entries(mails))
      if (who.length > 1) add("warning", "duplicate-email", who.join(", "), m);
    const active = new Set(users.filter((u) => u.active !== false).map((u) => u.id));
    for (const id of Object.keys(prov))
      if (!active.has(id) && prov[id].status === "active")
        add(
          "warning",
          "orphan-workspace",
          id,
          "provisioned and active but not in the active roster",
        );
    for (const id of active)
      if (!prov[id])
        add(
          "info",
          "not-provisioned",
          id,
          "in the roster but has no workspace yet (provisioning job will create it)",
        );
    const err = issues.filter((x) => x.severity === "error").length,
      warn = issues.filter((x) => x.severity === "warning").length,
      score = users.length
        ? Math.max(0, Math.round(100 - ((err * 3 + warn) / users.length) * 100))
        : 100;
    const report = {
      at: ctx.now().toISOString(),
      users: users.length,
      errors: err,
      warnings: warn,
      score,
    };
    const hist = ctx.sys.get("dq-history") || [];
    ctx.sys.put("dq-history", [...hist, report].slice(-60));
    ctx.sys.put("dq-report", { ...report, issues: issues.slice(0, 500) });
    if (err) ctx.emit("dataquality.errors", { errors: err });
    return {
      usersChecked: users.length,
      qualityScore: score,
      errors: err,
      warnings: warn,
      info: issues.length - err - warn,
      byRule: Object.entries(
        issues.reduce((m, x) => ((m[x.rule] = (m[x.rule] || 0) + 1), m), {}),
      ).map(([rule, n]) => ({ rule, n })),
      issues: issues.slice(0, 50),
      trend: [...hist, report].slice(-5).map((h) => ({ at: h.at.slice(0, 10), score: h.score })),
      note: "The sweep reports and never edits: fixing identities is a human decision because merging the wrong two people is worse than a duplicate.",
    };
  },
});
