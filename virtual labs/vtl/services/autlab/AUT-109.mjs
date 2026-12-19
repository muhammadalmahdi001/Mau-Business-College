import { svc, f } from "../../core/define.mjs";
export default svc({
  id: "AUT-109",
  lab: "AUTLAB",
  title: "Automatic formative feedback from autograde results",
  summary:
    "Turns each failed automated check into specific, actionable feedback text for the learner, once per graded version, and adds an encouragement line keyed to the score band; stored in the learner's workspace for display and portal sync.",
  actor: "admin",
  stateful: true,
  fields: [f("maxPerRun", "number", 200)],
  auto: { every: "10m", input: {} },
  run(i, ctx) {
    const S = ctx.shared;
    let made = 0;
    const out = [];
    const tips = (c) => {
      let m;
      if ((m = /^at least (\d+) words/.exec(c.check)))
        return `Your submission is too short (${c.detail}). Expand it to at least ${m[1]} words with explanation and evidence.`;
      if ((m = /^mentions "(.+)"/.exec(c.check)))
        return `Your work never mentions "${m[1]}". Show that you addressed it, or explain why it does not apply.`;
      if ((m = /^has section "(.+)"/.exec(c.check)))
        return `Add a clearly headed "${m[1]}" section.`;
      if ((m = /^free of "(.+)"/.exec(c.check)))
        return `Remove placeholder text "${m[1]}": submit finished work.`;
      return `Fix: ${c.check}`;
    };
    for (const k of S.keys("autograde:")) {
      if (made >= i.maxPerRun) break;
      const g = S.get(k),
        fk = `feedback:${k.slice("autograde:".length)}`;
      if (S.get(fk)?.sha === g.sha) continue;
      const fails = g.checks.filter((c) => !c.pass),
        band =
          g.score >= 90
            ? "Excellent: ready for trainer review."
            : g.score >= 75
              ? "Good: fix the points below and it is ready for trainer review."
              : g.score >= 50
                ? "Getting there: work through each point below, then resubmit."
                : "Substantial work needed: use the points below as a checklist before resubmitting.",
        fb = {
          learner: g.learner,
          taskId: g.taskId,
          version: g.version,
          sha: g.sha,
          summary: band,
          points: fails.map(tips),
          at: ctx.now().toISOString(),
        };
      S.put(fk, fb);
      const W = ctx.store.scope(`ws:${g.learner}`),
        list = W.get("feedback") || [];
      list.push({
        taskId: g.taskId,
        version: g.version,
        summary: band,
        points: fb.points,
        at: fb.at,
      });
      W.put("feedback", list.slice(-100));
      made++;
      out.push({
        learner: g.learner,
        taskId: g.taskId,
        version: g.version,
        points: fb.points.length,
      });
    }
    return {
      feedbackCreated: made,
      items: out,
      source: "AUT-102 advisory results (idempotent per graded version)",
    };
  },
});
