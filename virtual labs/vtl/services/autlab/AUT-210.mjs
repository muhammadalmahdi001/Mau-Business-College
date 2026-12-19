import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "AUT-210",
  lab: "AUTLAB",
  title:
    "Storage quota enforcer: measure each learner workspace, flag soft/hard limit breaches & largest keys",
  summary:
    "Measures the stored size of every learner workspace (including its largest entries), compares it with a soft warning level and a hard quota, queues a warning to the learner at the soft limit, records an over-quota flag at the hard limit so new submissions can be refused by the portal, and reports total platform storage and growth since the last run.",
  actor: "admin",
  stateful: true,
  fields: [
    f("softKb", "number", 512),
    f("hardKb", "number", 1024),
    f("topKeys", "number", 3),
    f("prefix", "text", "ws:"),
  ],
  auto: { every: "6h", input: {} },
  run(i, ctx) {
    need(
      i.softKb > 0 && i.hardKb >= i.softKb && i.topKeys >= 1 && i.topKeys <= 10,
      "softKb > 0 and hardKb >= softKb",
    );
    const ns = ctx.store.namespaces(i.prefix),
      rows = [],
      outbox = ctx.sys.get("outbox") || [],
      flags = ctx.sys.get("quota-flags") || {},
      prev = ctx.sys.get("quota-last") || { totalKb: 0 },
      queued = [];
    let total = 0;
    for (const n of ns) {
      const S = ctx.store.scope(n),
        keys = S.keys(""),
        sizes = keys.map((k) => ({
          key: k,
          kb: Buffer.byteLength(JSON.stringify(S.get(k) ?? null)) / 1024,
        })),
        kb = sizes.reduce((a, b) => a + b.kb, 0);
      total += kb;
      const id = n.slice(i.prefix.length),
        level = kb >= i.hardKb ? "hard" : kb >= i.softKb ? "soft" : "ok";
      rows.push({
        workspace: id,
        kb: round(kb, 1),
        pctOfHard: round((kb / i.hardKb) * 100, 0),
        level,
        largest: sizes
          .sort((a, b) => b.kb - a.kb)
          .slice(0, i.topKeys)
          .map((x) => `${x.key} (${round(x.kb, 1)} KB)`),
      });
      if (level !== "ok" && flags[id] !== level) {
        outbox.push({
          to: id,
          channel: "email",
          stage: `quota-${level}`,
          message:
            level === "hard"
              ? `Your workspace is over its ${i.hardKb} KB quota (${round(kb, 0)} KB): new submissions will be refused until you clear space.`
              : `Your workspace is using ${round(kb, 0)} KB of ${i.hardKb} KB.`,
          queuedAt: ctx.now().toISOString(),
        });
        queued.push({ workspace: id, level });
        ctx.audit("quota.flag", id, { level, kb: round(kb, 0) });
        flags[id] = level;
      } else if (level === "ok" && flags[id]) {
        delete flags[id];
        ctx.audit("quota.clear", id, {});
      }
    }
    ctx.sys.put("quota-flags", flags);
    ctx.sys.put("outbox", outbox.slice(-2000));
    ctx.sys.put("quota-last", { totalKb: total, at: ctx.now().toISOString() });
    return {
      workspacesMeasured: rows.length,
      totalKb: round(total, 1),
      growthSinceLastRunKb: round(total - prev.totalKb, 1),
      softBreaches: rows.filter((r) => r.level === "soft").length,
      hardBreaches: rows.filter((r) => r.level === "hard").map((r) => r.workspace),
      flagsActive: flags,
      notificationsQueued: queued,
      largest: rows.sort((a, b) => b.kb - a.kb).slice(0, 10),
      note: "Sizes are the JSON-serialised size of stored values, a close proxy for disk use. The over-quota flag is advisory: the portal or gateway must read quota-flags to refuse writes.",
    };
  },
});
