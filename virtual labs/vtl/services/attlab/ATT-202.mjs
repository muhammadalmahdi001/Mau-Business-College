import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const hungarian = (cost) => {
  const n = cost.length,
    m = cost[0].length,
    INF = 1e12,
    u = Array(n + 1).fill(0),
    v = Array(m + 1).fill(0),
    p = Array(m + 1).fill(0),
    way = Array(m + 1).fill(0);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = Array(m + 1).fill(INF),
      used = Array(m + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = INF,
        j1 = 0;
      for (let j = 1; j <= m; j++)
        if (!used[j]) {
          const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
          if (cur < minv[j]) {
            minv[j] = cur;
            way[j] = j0;
          }
          if (minv[j] < delta) {
            delta = minv[j];
            j1 = j;
          }
        }
      for (let j = 0; j <= m; j++)
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else minv[j] -= delta;
      j0 = j1;
    } while (p[j0] !== 0);
    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0);
  }
  const a = Array(n).fill(-1);
  for (let j = 1; j <= m; j++) if (p[j]) a[p[j] - 1] = j - 1;
  return a;
};
export default svc({
  id: "ATT-202",
  lab: "ATTLAB",
  title:
    "Optimal attachment placement: Hungarian assignment of students to host organisations with capacities",
  summary:
    "Matches students to host organisations to minimise total dissatisfaction using the Hungarian algorithm: cost combines the student's ranked preference, a skills-mismatch penalty and distance from home or lodging, host capacities are respected by expanding each host into slots, and the result is compared with a naive first-come allocation.",
  fields: [
    f("students", "json", [
      {
        name: "Amina",
        skills: ["networking", "linux"],
        prefs: ["Telco A", "Bank B", "School C"],
        distanceKm: { "Telco A": 12, "Bank B": 4, "School C": 30 },
      },
      {
        name: "Brian",
        skills: ["electrical", "plc"],
        prefs: ["Factory D", "Telco A", "Bank B"],
        distanceKm: { "Factory D": 8, "Telco A": 15, "Bank B": 6 },
      },
      {
        name: "Chao",
        skills: ["networking", "security"],
        prefs: ["Bank B", "Telco A", "School C"],
        distanceKm: { "Bank B": 3, "Telco A": 20, "School C": 9 },
      },
      {
        name: "Dee",
        skills: ["teaching", "ict"],
        prefs: ["School C", "Bank B", "Telco A"],
        distanceKm: { "School C": 5, "Bank B": 12, "Telco A": 14 },
      },
    ]),
    f("hosts", "json", [
      { name: "Telco A", capacity: 1, needs: ["networking", "linux"] },
      { name: "Bank B", capacity: 2, needs: ["security", "networking"] },
      { name: "School C", capacity: 1, needs: ["teaching", "ict"] },
      { name: "Factory D", capacity: 1, needs: ["electrical", "plc"] },
    ]),
    f("wPref", "number", 10),
    f("wSkill", "number", 8),
    f("wDist", "number", 0.5),
  ],
  run(i) {
    const S = i.students,
      H = i.hosts;
    need(
      S.length >= 2 && H.length >= 1 && H.reduce((a, h) => a + h.capacity, 0) >= S.length,
      "total host capacity must be at least the number of students",
    );
    const slots = H.flatMap((h) => Array.from({ length: h.capacity }, () => h)),
      cost = (s, h) => {
        const rank = s.prefs.indexOf(h.name),
          pr = rank < 0 ? s.prefs.length + 2 : rank,
          miss = h.needs.filter((n) => !s.skills.includes(n)).length / (h.needs.length || 1);
        return i.wPref * pr + i.wSkill * miss * 5 + i.wDist * (s.distanceKm?.[h.name] ?? 25);
      },
      C = S.map((s) => slots.map((h) => cost(s, h))),
      a = hungarian(C),
      total = a.reduce((t, j, k) => t + C[k][j], 0),
      naive = S.map((s, k) => slots[k]),
      nTotal = naive.reduce((t, h, k) => t + cost(S[k], h), 0);
    const rows = S.map((s, k) => {
      const h = slots[a[k]],
        rank = s.prefs.indexOf(h.name);
      return {
        student: s.name,
        placedAt: h.name,
        preferenceRank: rank < 0 ? "not listed" : rank + 1,
        skillsMissing: h.needs.filter((n) => !s.skills.includes(n)),
        distanceKm: s.distanceKm?.[h.name] ?? null,
        cost: round(C[k][a[k]], 2),
      };
    });
    const first = rows.filter((r) => r.preferenceRank === 1).length;
    return {
      assignments: rows,
      totalCost: round(total, 2),
      naiveFirstSlotTotalCost: round(nTotal, 2),
      improvementPct: round((1 - total / nTotal) * 100, 1),
      gotFirstChoice: first,
      gotTop2: rows.filter((r) => typeof r.preferenceRank === "number" && r.preferenceRank <= 2)
        .length,
      hostFill: H.map((h) => ({
        host: h.name,
        filled: rows.filter((r) => r.placedAt === h.name).length,
        capacity: h.capacity,
      })),
      unusedCapacity: H.reduce((x, h) => x + h.capacity, 0) - S.length,
      fairnessNote:
        "Minimising total cost can sacrifice one student for the group: check the worst individual cost and consider a min-max rule or a lottery for ties.",
      complexity: "Hungarian algorithm, O(n^3): exact, not a heuristic",
    };
  },
});
