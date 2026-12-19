import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
export default svc({
  id: "SIM-016",
  lab: "SIMCORE",
  title: "Feature flags with deterministic rollout",
  summary:
    "Trainers/admins define flags (percentage rollout, role allow-list, kill switch); every learner evaluates consistently by hashing flag+user, so gradual deployment is stable and reversible.",
  stateful: true,
  fields: [
    f("action", "text", "evaluate", "set | evaluate | list"),
    f("flag", "text", "IPL-049-external-simulator"),
    f("rolloutPct", "number", 25),
    f("roles", "json", ["trainer", "admin"]),
    f("enabled", "number", 1),
  ],
  run(i, ctx) {
    const store = ctx.shared;
    if (i.action === "set") {
      forbid(["trainer", "admin"].includes(ctx.user.role), "Only trainers/admins can change flags");
      need(i.rolloutPct >= 0 && i.rolloutPct <= 100, "rolloutPct 0-100");
      need(/^[\w.-]{1,60}$/.test(i.flag), "invalid flag name");
      const v = {
        enabled: !!i.enabled,
        rolloutPct: i.rolloutPct,
        roles: i.roles,
        updatedBy: ctx.user.id,
        updatedAt: ctx.now().toISOString(),
      };
      store.put(`flag:${i.flag}`, v);
      ctx.audit("flag.set", i.flag, v);
      return { flag: i.flag, ...v };
    }
    if (i.action === "list")
      return { flags: store.keys("flag:").map((k) => ({ flag: k.slice(5), ...store.get(k) })) };
    const fl = store.get(`flag:${i.flag}`);
    if (!fl) return { flag: i.flag, on: false, reason: "flag not defined (default off)" };
    const bucket = parseInt(sha(`${i.flag}:${ctx.user.id}`).slice(0, 8), 16) % 100;
    const on = fl.enabled && (fl.roles.includes(ctx.user.role) || bucket < fl.rolloutPct);
    return {
      flag: i.flag,
      on,
      bucket,
      rolloutPct: fl.rolloutPct,
      reason: !fl.enabled
        ? "kill switch off"
        : fl.roles.includes(ctx.user.role)
          ? "role allow-list"
          : on
            ? "inside rollout percentage"
            : "outside rollout percentage",
    };
  },
});
