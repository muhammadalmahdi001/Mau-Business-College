import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "ATT-107",
  lab: "ATTLAB",
  title: "Supervisor visit route planner (nearest neighbour + 2-opt)",
  summary:
    "Plans the shortest tour for a visiting lecturer across workplace sites using great-circle distances: builds a nearest-neighbour tour, improves it with 2-opt, and reports the saving, per-leg distances and travel time.",
  fields: [
    f("start", "json", { name: "College", lat: -0.3031, lng: 36.08 }),
    f("sites", "json", [
      { name: "Tea factory", lat: -0.02, lng: 35.56 },
      { name: "Bank branch", lat: -0.283, lng: 36.066 },
      { name: "Hospital", lat: -0.306, lng: 36.075 },
      { name: "Dairy plant", lat: -0.43, lng: 36.07 },
      { name: "Sawmill", lat: -0.5, lng: 35.85 },
      { name: "Hotel", lat: -0.28, lng: 36.06 },
    ]),
    f("speedKmh", "number", 45),
    f("visitMinutes", "number", 40),
    f("returnToStart", "text", "yes"),
  ],
  run(i) {
    need(i.sites.length >= 2 && i.sites.length <= 25 && i.speedKmh > 0, "2-25 sites, speed>0");
    const P = [i.start, ...i.sites],
      R = 6371,
      rad = Math.PI / 180,
      d = (a, b) =>
        2 *
        R *
        Math.asin(
          Math.sqrt(
            Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
              Math.cos(a.lat * rad) *
                Math.cos(b.lat * rad) *
                Math.sin(((b.lng - a.lng) * rad) / 2) ** 2,
          ),
        ),
      ret = i.returnToStart === "yes",
      len = (t) => {
        let s = 0;
        for (let k = 1; k < t.length; k++) s += d(P[t[k - 1]], P[t[k]]);
        return ret ? s + d(P[t[t.length - 1]], P[t[0]]) : s;
      };
    let cur = 0,
      un = new Set(P.map((_, k) => k).slice(1)),
      nn = [0];
    while (un.size) {
      let best = null,
        bd = Infinity;
      for (const k of un)
        if (d(P[cur], P[k]) < bd) {
          bd = d(P[cur], P[k]);
          best = k;
        }
      nn.push(best);
      un.delete(best);
      cur = best;
    }
    let t = [...nn],
      improved = true,
      passes = 0;
    while (improved && passes++ < 100) {
      improved = false;
      for (let a = 1; a < t.length - 1; a++)
        for (let b = a + 1; b < t.length; b++) {
          const c = [...t.slice(0, a), ...t.slice(a, b + 1).reverse(), ...t.slice(b + 1)];
          if (len(c) < len(t) - 1e-9) {
            t = c;
            improved = true;
          }
        }
    }
    const legs = [];
    const route = ret ? [...t, 0] : t;
    for (let k = 1; k < route.length; k++)
      legs.push({
        from: P[route[k - 1]].name,
        to: P[route[k]].name,
        km: round(d(P[route[k - 1]], P[route[k]]), 1),
      });
    const given = [0, ...i.sites.map((_, k) => k + 1)],
      km = len(t);
    return {
      order: route.map((k) => P[k].name),
      totalKm: round(km, 1),
      legs,
      travelHours: round(km / i.speedKmh, 2),
      visitHours: round((i.sites.length * i.visitMinutes) / 60, 2),
      totalDayHours: round(km / i.speedKmh + (i.sites.length * i.visitMinutes) / 60, 2),
      vsListedOrderKm: round(len(given), 1),
      nearestNeighbourKm: round(len(nn), 1),
      savingVsListedPct: round(((len(given) - km) / len(given)) * 100, 1),
      twoOptPasses: passes - 1,
      note: "Straight-line distance understates road distance by roughly 20-40%: use it to compare orders, not to quote mileage.",
    };
  },
});
