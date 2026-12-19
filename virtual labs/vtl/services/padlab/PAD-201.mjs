import { svc, f } from "../../core/define.mjs";
import { need, round, rng } from "../../core/util.mjs";
export default svc({
  id: "PAD-201",
  lab: "PADLAB",
  title: "Project schedule risk: critical path (CPM) plus Monte Carlo on PERT/triangular durations",
  summary:
    "Runs the critical-path method on an activity network with optimistic/most-likely/pessimistic durations, then simulates thousands of projects by sampling each duration to give the probability of finishing by a deadline, the P50/P80/P90 completion times and each activity's criticality index (how often it lands on the critical path).",
  fields: [
    f("activities", "json", [
      { id: "A", name: "Needs assessment", after: [], o: 3, m: 5, p: 10 },
      { id: "B", name: "Procurement", after: ["A"], o: 10, m: 15, p: 30 },
      { id: "C", name: "Site preparation", after: ["A"], o: 5, m: 8, p: 14 },
      { id: "D", name: "Installation", after: ["B", "C"], o: 6, m: 10, p: 20 },
      { id: "E", name: "Staff training", after: ["A"], o: 4, m: 6, p: 9 },
      { id: "F", name: "Commissioning", after: ["D", "E"], o: 2, m: 3, p: 8 },
    ]),
    f("deadlineDays", "number", 40),
    f("runs", "number", 5000),
    f("seed", "text", "pert-1"),
  ],
  run(i) {
    const A = i.activities,
      ids = A.map((a) => a.id);
    need(
      A.length >= 2 &&
        A.length <= 60 &&
        new Set(ids).size === A.length &&
        A.every(
          (a) =>
            a.o <= a.m && a.m <= a.p && a.o >= 0 && (a.after || []).every((d) => ids.includes(d)),
        ),
      "unique ids; o <= m <= p; predecessors must exist",
    );
    const order = [],
      seen = new Set();
    while (order.length < A.length) {
      const nx = A.find((a) => !seen.has(a.id) && (a.after || []).every((d) => seen.has(d)));
      need(nx, "dependency cycle detected");
      order.push(nx);
      seen.add(nx.id);
    }
    const sched = (dur) => {
      const es = {},
        ef = {};
      for (const a of order) {
        es[a.id] = Math.max(0, ...(a.after || []).map((d) => ef[d]));
        ef[a.id] = es[a.id] + dur[a.id];
      }
      const end = Math.max(...Object.values(ef)),
        ls = {},
        lf = {};
      for (const a of [...order].reverse()) {
        const succ = A.filter((b) => (b.after || []).includes(a.id));
        lf[a.id] = succ.length ? Math.min(...succ.map((b) => ls[b.id])) : end;
        ls[a.id] = lf[a.id] - dur[a.id];
      }
      return {
        es,
        ef,
        ls,
        lf,
        end,
        slack: Object.fromEntries(A.map((a) => [a.id, round(ls[a.id] - es[a.id], 6)])),
      };
    };
    const pm = Object.fromEntries(A.map((a) => [a.id, (a.o + 4 * a.m + a.p) / 6])),
      det = sched(pm),
      vari = Object.fromEntries(A.map((a) => [a.id, ((a.p - a.o) / 6) ** 2])),
      crit = A.filter((a) => det.slack[a.id] < 1e-6),
      r = rng(i.seed),
      samp = (a) => {
        if (a.p === a.o) return a.o;
        const u = r(),
          c = (a.m - a.o) / (a.p - a.o);
        return u < c
          ? a.o + Math.sqrt(u * (a.p - a.o) * (a.m - a.o))
          : a.p - Math.sqrt((1 - u) * (a.p - a.o) * (a.p - a.m));
      };
    need(i.runs >= 500 && i.runs <= 50000, "runs 500-50000");
    const ends = [],
      cnt = Object.fromEntries(ids.map((x) => [x, 0]));
    for (let k = 0; k < i.runs; k++) {
      const d = Object.fromEntries(A.map((a) => [a.id, samp(a)])),
        s = sched(d);
      ends.push(s.end);
      for (const a of A) if (s.slack[a.id] < 1e-6) cnt[a.id]++;
    }
    ends.sort((a, b) => a - b);
    const q = (p) => ends[Math.min(ends.length - 1, Math.floor(p * ends.length))],
      mean = ends.reduce((a, b) => a + b, 0) / ends.length,
      sdCp = Math.sqrt(crit.reduce((s, a) => s + vari[a.id], 0));
    return {
      deterministicPertDuration: round(det.end, 2),
      criticalPath: crit.map((a) => a.id).join(" → "),
      activities: A.map((a) => ({
        id: a.id,
        name: a.name,
        expected: round(pm[a.id], 2),
        earliestStart: round(det.es[a.id], 2),
        earliestFinish: round(det.ef[a.id], 2),
        slack: det.slack[a.id],
        criticalityIndexPct: round((cnt[a.id] / i.runs) * 100, 1),
      })),
      monteCarlo: {
        runs: i.runs,
        mean: round(mean, 2),
        p50: round(q(0.5), 1),
        p80: round(q(0.8), 1),
        p90: round(q(0.9), 1),
        probabilityMeetDeadlinePct: round(
          (ends.filter((e) => e <= i.deadlineDays).length / ends.length) * 100,
          1,
        ),
        deadline: i.deadlineDays,
      },
      pertNormalApproxProbabilityPct: sdCp
        ? round(
            100 * (0.5 * (1 + Math.tanh(((i.deadlineDays - det.end) / sdCp) * 0.7978845608))),
            1,
          )
        : null,
      lesson:
        "Monte Carlo mean exceeds the deterministic PERT length when several paths are nearly critical (merge bias): a schedule built from single-point estimates is optimistic. Near-critical activities appear in the criticality index even when slack is positive.",
    };
  },
});
