import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
export default svc({
  id: "EVL-003",
  lab: "EVLAB",
  title: "Rubric versioning & competency scoring",
  summary:
    "Trainers define immutable, hash-sealed rubric versions (weighted criteria, must-pass criteria, pass mark); scoring always references an exact version so past decisions remain reproducible after rubric changes.",
  stateful: true,
  actor: "trainer",
  fields: [
    f("action", "text", "define", "define | score | view"),
    f("rubricId", "text", "IPL-VLSM-practical"),
    f("criteria", "json", [
      { id: "c1", name: "Correct subnet sizing", weight: 40, mustPass: true, max: 4 },
      { id: "c2", name: "No overlap / alignment", weight: 30, mustPass: true, max: 4 },
      { id: "c3", name: "Documentation", weight: 30, mustPass: false, max: 4 },
    ]),
    f("passMarkPct", "number", 60),
    f("version", "number", 0, "0 = latest"),
    f("ratings", "json", { c1: 4, c2: 2, c3: 4 }),
  ],
  run(i, ctx) {
    const S = ctx.shared,
      head = S.get(`rubric:${i.rubricId}:latest`) || 0;
    if (i.action === "define") {
      forbid(["trainer", "admin"].includes(ctx.user.role), "Only trainers can define rubrics");
      need(Math.abs(sum(i.criteria.map((c) => c.weight)) - 100) < 1e-9, "weights must sum to 100");
      need(
        i.criteria.every((c) => c.max >= 1),
        "each criterion needs max >= 1",
      );
      const v = head + 1,
        body = {
          rubricId: i.rubricId,
          version: v,
          criteria: i.criteria,
          passMarkPct: i.passMarkPct,
          author: ctx.user.id,
          at: ctx.now().toISOString(),
        },
        seal = sha(JSON.stringify(body));
      S.put(`rubric:${i.rubricId}:v${v}`, { ...body, seal });
      S.put(`rubric:${i.rubricId}:latest`, v);
      ctx.audit("rubric.define", i.rubricId, { v, seal: seal.slice(0, 12) });
      return { rubricId: i.rubricId, version: v, seal: seal.slice(0, 16), immutable: true };
    }
    need(head, "Unknown rubric: a trainer must define it first");
    const ver = i.version || head,
      R = S.get(`rubric:${i.rubricId}:v${ver}`);
    need(R, `No version ${ver}`);
    const { seal, ...rest } = R;
    need(
      sha(JSON.stringify(rest)) === seal,
      "Rubric integrity failure: stored rubric does not match its seal",
    );
    if (i.action === "view") return { ...rest, seal: seal.slice(0, 16), latestVersion: head };
    need(i.action === "score", "action must be define, score or view");
    forbid(["trainer", "admin"].includes(ctx.user.role), "Only assessors can score");
    const rows = R.criteria.map((c) => {
        const s = i.ratings[c.id];
        need(Number.isFinite(s) && s >= 0 && s <= c.max, `rating for ${c.id} must be 0-${c.max}`);
        return {
          criterion: c.name,
          rating: s,
          max: c.max,
          weightedPct: round((s / c.max) * c.weight, 2),
          mustPass: c.mustPass,
          mustPassMet: !c.mustPass || s / c.max >= 0.5,
        };
      }),
      pct = sum(rows.map((r) => r.weightedPct)),
      failedMust = rows
        .filter((r) => (!r.mustPass || r.mustPassMet ? false : true))
        .map((r) => r.criterion);
    return {
      rubricVersionUsed: ver,
      scorePct: round(pct, 1),
      passMarkPct: R.passMarkPct,
      outcome: pct >= R.passMarkPct && !failedMust.length ? "COMPETENT" : "NOT YET COMPETENT",
      reason: failedMust.length
        ? `Must-pass criteria not met: ${failedMust.join(", ")}`
        : pct < R.passMarkPct
          ? "Below pass mark"
          : "All requirements met",
      criteria: rows,
      assessor: ctx.user.id,
    };
  },
});
