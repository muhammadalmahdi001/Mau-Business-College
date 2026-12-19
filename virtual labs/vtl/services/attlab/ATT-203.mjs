import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "ATT-203",
  lab: "ATTLAB",
  title: "Supervisor visit scheduling: balanced workload (LPT) and travel-time-aware visit routes",
  summary:
    "Assigns student site visits to supervisors so total workload (visit time plus travel) is balanced using the longest-processing-time rule, orders each supervisor's visits by nearest-neighbour from the college to cut travel, checks the weekly hour cap and reports imbalance against the theoretical lower bound.",
  fields: [
    f("visits", "json", [
      { student: "Amina", site: "Telco A", x: 12, y: 8, visitMin: 45 },
      { student: "Brian", site: "Factory D", x: -6, y: 14, visitMin: 60 },
      { student: "Chao", site: "Bank B", x: 3, y: -2, visitMin: 40 },
      { student: "Dee", site: "School C", x: 20, y: -10, visitMin: 45 },
      { student: "Eli", site: "Hotel E", x: -15, y: -12, visitMin: 50 },
      { student: "Fatma", site: "Hospital F", x: 8, y: 25, visitMin: 60 },
      { student: "Gad", site: "Telco A", x: 12, y: 8, visitMin: 30 },
    ]),
    f("supervisors", "json", ["Mr. Otieno", "Ms. Wanjiru", "Dr. Hassan"]),
    f("speedKmPerH", "number", 40),
    f("weeklyCapMin", "number", 360),
  ],
  run(i) {
    const V = i.visits,
      S = i.supervisors;
    need(
      V.length >= 2 &&
        S.length >= 2 &&
        i.speedKmPerH > 0 &&
        V.every((v) => Number.isFinite(v.x) && Number.isFinite(v.y) && v.visitMin > 0),
      "visits and >= 2 supervisors",
    );
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y),
      origin = { x: 0, y: 0 },
      trav = (a, b) => (d(a, b) / i.speedKmPerH) * 60,
      load = S.map(() => ({ items: [], min: 0 }));
    for (const v of [...V].sort(
      (a, b) => b.visitMin + trav(origin, b) * 2 - (a.visitMin + trav(origin, a) * 2),
    )) {
      const k = load.reduce((bk, l, q) => (l.min < load[bk].min ? q : bk), 0);
      load[k].items.push(v);
      load[k].min += v.visitMin + trav(origin, v) * 2 * 0.5;
    }
    const plan = load.map((l, k) => {
        let cur = origin,
          left = [...l.items],
          route = [],
          travel = 0,
          visit = 0,
          t = 0;
        while (left.length) {
          left.sort((a, b) => d(cur, a) - d(cur, b));
          const n = left.shift(),
            tm = trav(cur, n);
          travel += tm;
          visit += n.visitMin;
          t += tm + n.visitMin;
          route.push({
            stop: n.site,
            student: n.student,
            travelMinFromPrevious: round(tm, 0),
            visitMin: n.visitMin,
          });
          cur = n;
        }
        const back = trav(cur, origin);
        travel += back;
        return {
          supervisor: S[k],
          visits: route,
          travelMin: round(travel, 0),
          visitMin: visit,
          totalMin: round(travel + visit, 0),
          overCap: travel + visit > i.weeklyCapMin,
        };
      }),
      tot = plan.map((p) => p.totalMin),
      lb = tot.reduce((a, b) => a + b, 0) / S.length;
    return {
      plan,
      busiestMin: Math.max(...tot),
      lightestMin: Math.min(...tot),
      imbalanceMin: Math.round(Math.max(...tot) - Math.min(...tot)),
      theoreticalBalancedMin: round(lb, 0),
      overCapSupervisors: plan.filter((p) => p.overCap).map((p) => p.supervisor),
      note: "LPT balancing is a heuristic (within 4/3 of optimal makespan); nearest-neighbour routing is not optimal either. For clustered sites, assign by region first to cut travel further.",
    };
  },
});
