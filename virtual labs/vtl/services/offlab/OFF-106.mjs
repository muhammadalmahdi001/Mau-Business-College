import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const fact = (n) => {
  let r = 1;
  for (let k = 2; k <= n; k++) r *= k;
  return r;
};
export default svc({
  id: "OFF-106",
  lab: "OFFLAB",
  title: "Service-desk staffing: Erlang-C queue model",
  summary:
    "Uses the Erlang-C formula to compute the probability a caller must wait, average wait, service level and occupancy for a number of agents, and finds the minimum staff that meets a service-level target.",
  fields: [
    f("callsPerHour", "number", 90),
    f("avgHandleMinutes", "number", 4),
    f("targetAnswerSeconds", "number", 20),
    f("targetServiceLevelPct", "number", 80),
    f("maxOccupancyPct", "number", 85),
    f("shrinkagePct", "number", 25, "breaks, leave, training"),
  ],
  run(i) {
    need(i.callsPerHour > 0 && i.avgHandleMinutes > 0, "calls and handle time > 0");
    const A = (i.callsPerHour * i.avgHandleMinutes) / 60,
      ec = (N) => {
        if (N <= A) return 1;
        let s = 0;
        for (let k = 0; k < N; k++) s += A ** k / fact(k);
        const top = (A ** N / fact(N)) * (N / (N - A));
        return top / (s + top);
      },
      sl = (N) =>
        1 - ec(N) * Math.exp((-(N - A) * i.targetAnswerSeconds) / (i.avgHandleMinutes * 60));
    let N = Math.floor(A) + 1;
    while (N < 500 && (sl(N) * 100 < i.targetServiceLevelPct || (A / N) * 100 > i.maxOccupancyPct))
      N++;
    const rows = [N - 1, N, N + 1]
      .filter((x) => x > A)
      .map((x) => ({
        agentsOnPhone: x,
        probabilityWaitPct: round(ec(x) * 100, 1),
        serviceLevelPct: round(sl(x) * 100, 1),
        avgWaitSeconds: round((ec(x) * i.avgHandleMinutes * 60) / (x - A), 1),
        occupancyPct: round((A / x) * 100, 1),
      }));
    return {
      offeredLoadErlangs: round(A, 2),
      minimumAgentsOnPhone: N,
      rosteredAgentsAfterShrinkage: Math.ceil(N / (1 - i.shrinkagePct / 100)),
      options: rows,
      insight:
        "Staffing at the load (A agents) gives an unstable, ever-growing queue: extra agents buy large service-level gains until occupancy drops near the target.",
    };
  },
});
