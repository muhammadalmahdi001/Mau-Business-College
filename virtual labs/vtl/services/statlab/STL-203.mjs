import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { chi2sf } from "../../core/stats.mjs";
const km = (obs) => {
  const times = [...new Set(obs.filter((o) => o.event).map((o) => o.t))].sort((a, b) => a - b);
  let S = 1,
    gw = 0;
  const rows = [];
  for (const t of times) {
    const atRisk = obs.filter((o) => o.t >= t).length,
      d = obs.filter((o) => o.t === t && o.event).length,
      cens = obs.filter((o) => o.t === t && !o.event).length;
    S *= 1 - d / atRisk;
    if (atRisk > d) gw += d / (atRisk * (atRisk - d));
    const se = S * Math.sqrt(gw);
    rows.push({
      time: t,
      atRisk,
      events: d,
      censoredAtTime: cens,
      survival: round(S, 4),
      ciLow: round(Math.max(0, S - 1.96 * se), 4),
      ciHigh: round(Math.min(1, S + 1.96 * se), 4),
    });
  }
  const med = rows.find((r) => r.survival <= 0.5);
  return { rows, median: med ? med.time : null };
};
export default svc({
  id: "STL-203",
  lab: "STATLAB",
  title: "Kaplan-Meier survival curves with Greenwood intervals, median time & log-rank test",
  summary:
    "Estimates survival (time-to-event, e.g. time to dropout or equipment failure) from data with censoring using the Kaplan-Meier product-limit method, gives Greenwood confidence intervals and the median survival time, and compares two groups with the log-rank test (observed vs expected events).",
  fields: [
    f("groupA", "json", {
      name: "Mentored",
      times: [5, 8, 12, 12, 15, 20, 24, 24, 30, 30],
      events: [1, 1, 1, 0, 1, 0, 1, 0, 1, 0],
    }),
    f("groupB", "json", {
      name: "Not mentored",
      times: [2, 3, 4, 6, 6, 8, 9, 12, 15, 18],
      events: [1, 1, 1, 1, 0, 1, 1, 1, 0, 1],
    }),
  ],
  run(i) {
    const mk = (g) => {
      need(
        Array.isArray(g.times) &&
          g.times.length === g.events.length &&
          g.times.length >= 3 &&
          g.times.every((t) => t > 0) &&
          g.events.every((e) => e === 0 || e === 1),
        `${g.name}: times > 0 and events 0/1 of equal length (>= 3)`,
      );
      return g.times.map((t, k) => ({ t, event: g.events[k] === 1 }));
    };
    const A = mk(i.groupA),
      B = mk(i.groupB),
      ka = km(A),
      kb = km(B);
    const T = [...new Set([...A, ...B].filter((o) => o.event).map((o) => o.t))].sort(
      (a, b) => a - b,
    );
    let O = 0,
      E = 0,
      V = 0;
    for (const t of T) {
      const nA = A.filter((o) => o.t >= t).length,
        nB = B.filter((o) => o.t >= t).length,
        n = nA + nB,
        dA = A.filter((o) => o.t === t && o.event).length,
        d = dA + B.filter((o) => o.t === t && o.event).length;
      O += dA;
      E += (d * nA) / n;
      if (n > 1) V += (d * (nA / n) * (1 - nA / n) * (n - d)) / (n - 1);
    }
    const chi = V > 0 ? (O - E) ** 2 / V : 0,
      p = chi2sf(chi, 1);
    return {
      groupA: {
        name: i.groupA.name,
        n: A.length,
        events: A.filter((o) => o.event).length,
        censored: A.filter((o) => !o.event).length,
        medianSurvival: ka.median ?? "not reached",
        table: ka.rows,
      },
      groupB: {
        name: i.groupB.name,
        n: B.length,
        events: B.filter((o) => o.event).length,
        censored: B.filter((o) => !o.event).length,
        medianSurvival: kb.median ?? "not reached",
        table: kb.rows,
      },
      logRank: {
        observedEventsA: O,
        expectedEventsA: round(E, 3),
        chiSquare: round(chi, 4),
        df: 1,
        pValue: +p.toPrecision(4),
        significantAt5pct: p < 0.05,
        hazardRatioApprox: round(
          O /
            E /
            ((A.filter((o) => o.event).length + B.filter((o) => o.event).length - O) /
              T.reduce((s, t) => {
                const nA = A.filter((o) => o.t >= t).length,
                  nB = B.filter((o) => o.t >= t).length,
                  d = [...A, ...B].filter((o) => o.t === t && o.event).length;
                return s + (d * nB) / (nA + nB);
              }, 0)),
          3,
        ),
      },
      caveat:
        "Assumes censoring is non-informative (people who leave follow-up are not systematically different) and, for the log-rank test, proportional hazards between groups.",
    };
  },
});
