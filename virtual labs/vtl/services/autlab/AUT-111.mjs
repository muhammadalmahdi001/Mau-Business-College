import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
export default svc({
  id: "AUT-111",
  lab: "AUTLAB",
  title: "Retention purge of transient automation data (dry-run capable)",
  summary:
    "Removes expired transient records (reminders, delivered inbox entries, dead letters, old advisory autograde results and backups) according to per-class retention periods. Learner evidence, the audit log and the event log are never touched. Supports dry-run.",
  actor: "admin",
  stateful: true,
  fields: [
    f("dryRun", "text", "yes", "yes | no", ["yes", "no"]),
    f("retentionDays", "json", {
      reminders: 90,
      inbox: 30,
      deadLetters: 60,
      autograde: 365,
      plagiarismFlags: 365,
    }),
  ],
  auto: { every: "1d", input: { dryRun: "no" } },
  run(i, ctx) {
    const cut = (d) => new Date(ctx.now() - d * 864e5).toISOString(),
      dry = i.dryRun !== "no",
      S = ctx.shared,
      found = {},
      rm = [];
    for (const [k, d] of Object.entries(i.retentionDays))
      need(Number.isFinite(d) && d >= 1, `retentionDays.${k} must be >= 1`);
    const R = i.retentionDays;
    for (const k of S.keys("reminder:")) {
      const r = S.get(k);
      if (r.queuedAt < cut(R.reminders)) rm.push(["reminders", k]);
    }
    for (const k of S.keys("autograde:")) {
      if (S.get(k).at < cut(R.autograde)) rm.push(["autograde", k]);
    }
    for (const k of S.keys("plag:")) {
      if (S.get(k).at < cut(R.plagiarismFlags)) rm.push(["plagiarismFlags", k]);
    }
    const inboxCut = cut(R.inbox),
      inboxes = S.keys("inbox:")
        .map((k) => [k, S.get(k)])
        .map(([k, v]) => [k, v, v.filter((e) => e.at < inboxCut)]);
    for (const [k, , old] of inboxes) if (old.length) rm.push(["inbox", k, old.length]);
    const dl = ctx.sys.get("bus:dead") || [],
      oldDl = dl.filter((e) => e.deadAt < cut(R.deadLetters));
    if (oldDl.length) rm.push(["deadLetters", "bus:dead", oldDl.length]);
    for (const [c, k, n] of rm) found[c] = (found[c] || 0) + (n || 1);
    if (!dry) {
      for (const [c, k] of rm)
        if (["reminders", "autograde", "plagiarismFlags"].includes(c)) S.del(k);
      for (const [k, v, old] of inboxes)
        if (old.length)
          S.put(
            k,
            v.filter((e) => e.at >= inboxCut),
          );
      if (oldDl.length)
        ctx.sys.put(
          "bus:dead",
          dl.filter((e) => e.deadAt >= cut(R.deadLetters)),
        );
      ctx.audit("retention.purge", "AUT-111", found);
    }
    return {
      mode: dry ? "DRY-RUN (nothing deleted)" : "PURGED",
      wouldRemoveOrRemoved: found,
      total: Object.values(found).reduce((a, b) => a + b, 0),
      protected: ["learner submissions and evidence", "audit log (hash chain)", "domain event log"],
    };
  },
});
