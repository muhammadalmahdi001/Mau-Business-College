import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
export default svc({
  id: "SIM-004",
  lab: "SIMCORE",
  title: "Student-isolated workspace inspector",
  summary:
    "Lists the stored work in a workspace with sizes. Learners can only see their own; trainers/admins may inspect a named learner. Cross-learner access attempts are refused and audited.",
  stateful: true,
  fields: [f("learnerId", "text", "", "blank = yourself")],
  run(i, ctx) {
    const target = i.learnerId || ctx.user.id;
    let ws;
    try {
      ws = ctx.wsOf(target);
    } catch (e) {
      ctx.audit("isolation.denied", target, { attemptedBy: ctx.user.id });
      throw e;
    }
    const keys = ws.keys();
    return {
      workspaceOf: target,
      items: keys.map((k) => ({ key: k, approxBytes: JSON.stringify(ws.get(k)).length })),
      count: keys.length,
      viewedBy: ctx.user.id,
      role: ctx.user.role,
    };
  },
});
