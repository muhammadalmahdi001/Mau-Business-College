import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
export default svc({
  id: "SIM-010",
  lab: "SIMCORE",
  title: "Per-learner reproducible scenario variants",
  summary:
    "Derives a unique but reproducible parameter set for each learner from a master seed (HMAC), so peers get different numbers while the trainer can regenerate any learner's exact variant for marking.",
  fields: [
    f("masterSeed", "text", "term3-2026"),
    f("taskId", "text", "IPL-015-task-A"),
    f("learnerId", "text", "", "blank = yourself"),
    f("params", "json", [
      { name: "hosts_a", min: 20, max: 120, step: 10 },
      { name: "hosts_b", min: 10, max: 60, step: 5 },
      { name: "baseNet", pick: ["10.10.0.0/16", "172.20.0.0/16", "192.168.0.0/16"] },
    ]),
  ],
  run(i, ctx) {
    const who = i.learnerId || ctx.user.id;
    forbid(
      who === ctx.user.id || ["trainer", "admin"].includes(ctx.user.role),
      "Only trainers may generate another learner's variant",
    );
    const r = rng(hmac(i.masterSeed, `${i.taskId}|${who}`)),
      v = {};
    for (const p of i.params) {
      if (p.pick) v[p.name] = r.pick(p.pick);
      else {
        need(p.max >= p.min && p.step > 0, `${p.name}: invalid range`);
        v[p.name] = p.min + r.int(0, Math.floor((p.max - p.min) / p.step)) * p.step;
      }
    }
    return {
      learner: who,
      taskId: i.taskId,
      variant: v,
      variantId: hmac(i.masterSeed, `${i.taskId}|${who}|${JSON.stringify(v)}`).slice(0, 12),
      note: "Same inputs always reproduce this variant; changing the learner changes the numbers.",
    };
  },
});
