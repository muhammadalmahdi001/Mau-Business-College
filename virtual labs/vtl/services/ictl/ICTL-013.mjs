import { svc, f } from "../../core/define.mjs";
import { need, round, sum, mean, sha, csv, VErr } from "../../core/util.mjs";
const MATRIX = {
    "1,1": 1,
    "1,2": 1,
    "1,3": 2,
    "2,1": 1,
    "2,2": 2,
    "2,3": 3,
    "3,1": 2,
    "3,2": 3,
    "3,3": 4,
  },
  SLA = {
    1: { resp: 0.25, fix: 4 },
    2: { resp: 1, fix: 8 },
    3: { resp: 4, fix: 24 },
    4: { resp: 8, fix: 72 },
  };
export default svc({
  id: "ICTL-013",
  lab: "ICTL",
  title: "Help-desk ticket triage & SLA tracker",
  summary:
    "Derives priority from an impact×urgency matrix (VIP uplift), computes response/resolution SLA deadlines and breaches at a given time, and orders the work queue.",
  fields: [
    f("tickets", "json", [
      { id: "T1", summary: "Whole campus Wi-Fi down", impact: 1, urgency: 1, opened: 0 },
      {
        id: "T2",
        summary: "Printer jam in office",
        impact: 3,
        urgency: 3,
        opened: 1,
        responded: 5,
      },
      {
        id: "T3",
        summary: "Lecturer cannot log in before exam",
        impact: 3,
        urgency: 1,
        opened: 2,
        vip: true,
      },
      { id: "T4", summary: "Request new mouse", impact: 3, urgency: 3, opened: 0, resolved: 30 },
    ]),
    f("nowHour", "number", 10),
  ],
  run(i) {
    const rows = i.tickets.map((t) => {
      need(
        [1, 2, 3].includes(t.impact) && [1, 2, 3].includes(t.urgency),
        `${t.id}: impact/urgency must be 1-3`,
      );
      let p = MATRIX[`${t.impact},${t.urgency}`];
      if (t.vip && p > 1) p--;
      const s = SLA[p],
        respBy = t.opened + s.resp,
        fixBy = t.opened + s.fix,
        now = i.nowHour;
      const respBreach = t.responded !== undefined ? t.responded > respBy : now > respBy,
        fixBreach = t.resolved !== undefined ? t.resolved > fixBy : now > fixBy;
      return {
        id: t.id,
        summary: t.summary,
        priority: `P${p}`,
        vipUplift: !!(t.vip && MATRIX[`${t.impact},${t.urgency}`] > 1),
        respondBy: respBy,
        resolveBy: fixBy,
        status:
          t.resolved !== undefined ? "closed" : t.responded !== undefined ? "in progress" : "new",
        responseBreached: respBreach,
        resolutionBreached: fixBreach,
        _p: p,
        _due: t.resolved !== undefined ? Infinity : fixBy,
      };
    });
    const queue = rows
      .filter((r) => r.status !== "closed")
      .sort((a, b) => a._p - b._p || a._due - b._due)
      .map((r) => r.id);
    return {
      tickets: rows.map(({ _p, _due, ...r }) => r),
      workQueue: queue,
      breaches: rows.filter((r) => r.responseBreached || r.resolutionBreached).map((r) => r.id),
    };
  },
});
