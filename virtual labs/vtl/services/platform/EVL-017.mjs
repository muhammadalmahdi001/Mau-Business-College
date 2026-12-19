import { svc, f } from "../../core/define.mjs";
import { need, forbid, round, sum, mean, sha, hmac, rng, VErr } from "../../core/util.mjs";
export default svc({
  id: "EVL-017",
  lab: "EVLAB",
  title: "Duplicate & conflicting result detection",
  summary:
    "Scans a batch of practical results for exact duplicates, conflicting outcomes for the same attempt, skipped attempt numbers, invalid scores and outcome/score inconsistencies before handoff.",
  fields: [
    f("results", "json", [
      { learner: "L1", unit: "U1", attempt: 1, outcome: "COMPETENT", score: 75, assessor: "T1" },
      { learner: "L1", unit: "U1", attempt: 1, outcome: "COMPETENT", score: 75, assessor: "T1" },
      { learner: "L2", unit: "U1", attempt: 1, outcome: "COMPETENT", score: 40, assessor: "T1" },
      { learner: "L3", unit: "U2", attempt: 1, outcome: "COMPETENT", score: 70, assessor: "T1" },
      {
        learner: "L3",
        unit: "U2",
        attempt: 1,
        outcome: "NOT_YET_COMPETENT",
        score: 45,
        assessor: "T2",
      },
      { learner: "L4", unit: "U2", attempt: 3, outcome: "COMPETENT", score: 61, assessor: "T2" },
      { learner: "L5", unit: "U3", attempt: 1, outcome: "COMPETENT", score: 130, assessor: "T1" },
    ]),
    f("passMark", "number", 50),
  ],
  run(i) {
    const F = [],
      g = {};
    i.results.forEach((r, k) => {
      (g[`${r.learner}|${r.unit}|${r.attempt}`] ||= []).push({ ...r, row: k + 1 });
      if (!(r.score >= 0 && r.score <= 100))
        F.push({ type: "INVALID_SCORE", rows: [k + 1], detail: `score ${r.score} outside 0-100` });
      else if ((r.outcome === "COMPETENT") !== r.score >= i.passMark)
        F.push({
          type: "OUTCOME_SCORE_MISMATCH",
          rows: [k + 1],
          detail: `${r.outcome} with score ${r.score} (pass mark ${i.passMark})`,
        });
    });
    for (const [k, rs] of Object.entries(g))
      if (rs.length > 1) {
        const same = rs.every((x) => x.outcome === rs[0].outcome && x.score === rs[0].score);
        F.push({
          type: same ? "EXACT_DUPLICATE" : "CONFLICTING_RESULTS",
          rows: rs.map((x) => x.row),
          detail: same
            ? `Duplicate record for ${k}`
            : `Different outcomes/scores for ${k} by ${rs.map((x) => x.assessor).join(" & ")}: moderate before sending`,
        });
      }
    const att = {};
    i.results.forEach((r) => (att[`${r.learner}|${r.unit}`] ||= new Set()).add(r.attempt));
    for (const [k, s] of Object.entries(att)) {
      const mx = Math.max(...s);
      for (let a = 1; a < mx; a++)
        if (!s.has(a))
          F.push({
            type: "MISSING_ATTEMPT",
            rows: [],
            detail: `${k}: attempt ${a} missing before attempt ${mx}`,
          });
    }
    return {
      checked: i.results.length,
      findings: F,
      safeToSend: F.length === 0,
      blockedRows: [...new Set(F.flatMap((x) => x.rows))].sort((a, b) => a - b),
    };
  },
});
