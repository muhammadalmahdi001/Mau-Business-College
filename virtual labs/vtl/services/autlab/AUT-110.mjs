import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "AUT-110",
  lab: "AUTLAB",
  title: "At-risk learner early-warning scoring from live activity",
  summary:
    "Scores every learner on inactivity, missed reminder stages, low autograde results and plagiarism flags from the stored data, records an at-risk flag with reasons when the score crosses the threshold, and publishes it once per change for trainers and the portal.",
  actor: "admin",
  stateful: true,
  fields: [
    f("inactiveDays", "number", 7),
    f("thresholdScore", "number", 40),
    f("lowGradeBelow", "number", 50),
  ],
  auto: { every: "1d", input: {} },
  run(i, ctx) {
    need(i.inactiveDays >= 1, "inactiveDays>=1");
    const S = ctx.shared,
      now = ctx.now(),
      prov = ctx.sys.get("provisioned") || {},
      learners = [
        ...new Set([
          ...ctx.store.namespaces("ws:").map((n) => n.slice(3)),
          ...Object.keys(prov).filter(
            (k) => prov[k].status === "active" && prov[k].role === "student",
          ),
        ]),
      ];
    const rows = [];
    for (const l of learners) {
      const W = ctx.store.scope(`ws:${l}`),
        subs = W.keys("svc:EVL-004:").map((k) => W.get(k)),
        last = subs
          .flatMap((s) => s.versions.map((v) => v.at))
          .sort()
          .at(-1),
        idle = last ? (now - new Date(last)) / 864e5 : null,
        grades = S.keys(`autograde:${l}:`).map((k) => S.get(k)),
        low = grades.filter((g) => g.score < i.lowGradeBelow).length,
        rem = S.keys(`reminder:${l}:`).map((k) => S.get(k)),
        overdue = rem.filter((r) => r.stage === "overdue").length,
        plag = S.keys("plag:")
          .map((k) => S.get(k))
          .filter((p) => p.learners.includes(l)).length;
      let score = 0;
      const why = [];
      if (idle === null) {
        score += 30;
        why.push("no submissions yet");
      } else if (idle >= i.inactiveDays) {
        score += Math.min(40, 20 + (idle - i.inactiveDays) * 2);
        why.push(`inactive ${round(idle, 0)} days`);
      }
      if (overdue) {
        score += 15 * Math.min(3, overdue);
        why.push(`${overdue} overdue task reminders`);
      }
      if (low) {
        score += 12 * Math.min(3, low);
        why.push(`${low} submissions below ${i.lowGradeBelow}%`);
      }
      if (plag) {
        score += 20;
        why.push(`${plag} similarity flag(s)`);
      }
      score = Math.min(100, score);
      const key = `atrisk:${l}`,
        prev = S.get(key),
        flagged = score >= i.thresholdScore,
        changed = !prev || prev.flagged !== flagged || Math.abs(prev.score - score) >= 15;
      if (changed) {
        S.put(key, { learner: l, score, flagged, reasons: why, at: now.toISOString() });
        if (flagged) ctx.audit("atrisk.flagged", key, { score, reasons: why });
      }
      rows.push({
        learner: l,
        riskScore: score,
        atRisk: flagged,
        reasons: why,
        published: changed && flagged,
      });
    }
    rows.sort((a, b) => b.riskScore - a.riskScore);
    return {
      learnersScored: rows.length,
      atRiskCount: rows.filter((r) => r.atRisk).length,
      learners: rows,
      note: "A flag prompts a supportive conversation, not a sanction: reasons are shown so a human can judge.",
    };
  },
});
