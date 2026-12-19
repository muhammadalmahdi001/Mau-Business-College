import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "AUT-107",
  lab: "AUTLAB",
  title: "Late-submission penalty & extension calculator",
  summary:
    "Applies a configurable late policy (grace period, percentage per day or per block, cap, hard cut-off) with approved extensions to each submission, returning days late, penalty points, the final mark and whether it is still accepted.",
  fields: [
    f(
      "policy",
      "json",
      { graceHours: 2, penaltyPctPerDay: 5, capPct: 40, rejectAfterDays: 10, blockHours: 24 },
      "set by the institution",
    ),
    f("submissions", "json", [
      { learner: "S1", due: "2026-10-20T15:00:00Z", submitted: "2026-10-20T16:30:00Z", mark: 80 },
      { learner: "S2", due: "2026-10-20T15:00:00Z", submitted: "2026-10-23T09:00:00Z", mark: 90 },
      {
        learner: "S3",
        due: "2026-10-20T15:00:00Z",
        submitted: "2026-10-25T09:00:00Z",
        mark: 70,
        extensionHours: 72,
      },
      { learner: "S4", due: "2026-10-01T15:00:00Z", submitted: "2026-10-28T09:00:00Z", mark: 95 },
    ]),
  ],
  run(i) {
    const p = i.policy;
    need(p.blockHours > 0 && p.capPct >= 0 && p.capPct <= 100, "valid policy");
    const rows = i.submissions.map((s) => {
      const due = new Date(s.due),
        sub = new Date(s.submitted);
      need(!Number.isNaN(+due) && !Number.isNaN(+sub), `${s.learner}: bad dates`);
      const eff = new Date(+due + (s.extensionHours || 0) * 36e5),
        lateH = (sub - eff) / 36e5;
      if (lateH <= p.graceHours)
        return {
          learner: s.learner,
          hoursLate: Math.max(0, round(lateH, 1)),
          penaltyPct: 0,
          markBefore: s.mark,
          finalMark: s.mark,
          status: "ON TIME" + (s.extensionHours ? " (extension)" : ""),
        };
      if (lateH / 24 > p.rejectAfterDays)
        return {
          learner: s.learner,
          hoursLate: round(lateH, 1),
          penaltyPct: null,
          markBefore: s.mark,
          finalMark: 0,
          status: `REJECTED: more than ${p.rejectAfterDays} days late`,
        };
      const blocks = Math.ceil(lateH / p.blockHours),
        pen = Math.min(p.capPct, blocks * p.penaltyPctPerDay),
        fin = round(s.mark * (1 - pen / 100), 1);
      return {
        learner: s.learner,
        hoursLate: round(lateH, 1),
        blocksLate: blocks,
        penaltyPct: pen,
        capped: pen === p.capPct,
        markBefore: s.mark,
        finalMark: fin,
        status: "LATE: penalty applied",
      };
    });
    return {
      results: rows,
      onTime: rows.filter((r) => r.status.startsWith("ON TIME")).length,
      penalised: rows.filter((r) => r.status.startsWith("LATE")).length,
      rejected: rows.filter((r) => r.status.startsWith("REJECTED")).length,
      note: "Where the unit is competency-based, a late penalty may not apply to the competent decision at all: this applies to scored components only.",
    };
  },
});
