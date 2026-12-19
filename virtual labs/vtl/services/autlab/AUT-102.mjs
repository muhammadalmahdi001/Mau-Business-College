import { svc, f } from "../../core/define.mjs";
import { need, round, sha } from "../../core/util.mjs";
export default svc({
  id: "AUT-102",
  lab: "AUTLAB",
  title: "Auto-grader pipeline: rubric checks on stored learner submissions",
  summary:
    "Scans every learner's stored practical submissions (EVL-004), grades each new version against a rubric (minimum length, required keywords, required sections, banned placeholder text) and records an advisory autograde result once per version. Never an official grade.",
  actor: "admin",
  stateful: true,
  fields: [
    f("minWords", "number", 30),
    f("requiredKeywords", "json", ["network", "subnet"]),
    f("requiredSections", "json", []),
    f("bannedPhrases", "json", ["lorem ipsum", "todo", "insert text here"]),
    f("maxPerRun", "number", 200),
  ],
  auto: { every: "10m", input: {} },
  run(i, ctx) {
    const S = ctx.shared;
    let scanned = 0,
      graded = 0;
    const results = [];
    for (const ns of ctx.store.namespaces("ws:")) {
      const learner = ns.slice(3),
        W = ctx.store.scope(ns);
      for (const key of W.keys("svc:EVL-004:")) {
        const sub = W.get(key),
          taskId = key.slice("svc:EVL-004:".length),
          v = sub?.versions?.at(-1);
        if (!v) continue;
        scanned++;
        const gk = `autograde:${learner}:${taskId}:${v.v}`;
        if (S.get(gk) && S.get(gk).sha === v.sha) continue;
        if (graded >= i.maxPerRun) continue;
        const text = v.content,
          low = text.toLowerCase(),
          words = (text.match(/\S+/g) || []).length,
          checks = [
            {
              check: `at least ${i.minWords} words`,
              pass: words >= i.minWords,
              detail: `${words} words`,
            },
            ...i.requiredKeywords.map((k) => ({
              check: `mentions "${k}"`,
              pass: low.includes(String(k).toLowerCase()),
            })),
            ...i.requiredSections.map((s) => ({
              check: `has section "${s}"`,
              pass: new RegExp(
                "^\\s*#*\\s*" + String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
                "im",
              ).test(text),
            })),
            ...i.bannedPhrases.map((b) => ({
              check: `free of "${b}"`,
              pass: !low.includes(String(b).toLowerCase()),
            })),
          ],
          passed = checks.filter((c) => c.pass).length,
          score = round((passed / checks.length) * 100, 1),
          rec = {
            learner,
            taskId,
            version: v.v,
            sha: v.sha,
            score,
            checks,
            advisory: true,
            at: ctx.now().toISOString(),
            outcomeHint:
              score >= 75
                ? "meets automated checks: ready for trainer review"
                : "fails automated checks: feedback generated",
          };
        S.put(gk, rec);
        graded++;
        ctx.audit("autograde.result", gk, { learner, taskId, version: v.v, score });
        results.push({ learner, taskId, version: v.v, score });
      }
    }
    return {
      learnersScanned: ctx.store.namespaces("ws:").length,
      submissionsScanned: scanned,
      newlyGraded: graded,
      results,
      note: "Advisory only: a trainer's competent / not-yet-competent decision is the official outcome (EVL-015).",
    };
  },
});
