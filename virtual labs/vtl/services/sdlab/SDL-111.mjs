import { svc, f } from "../../core/define.mjs";
import { need, rng, round } from "../../core/util.mjs";
import { barChart } from "../../core/svg.mjs";
// API rate-limit algorithms replayed on one request trace; reveals the fixed-window boundary burst.
const maxIn = (ts, w) => {
  let m = 0,
    j = 0;
  for (let k = 0; k < ts.length; k++) {
    while (ts[k] - ts[j] >= w) j++;
    m = Math.max(m, k - j + 1);
  }
  return m;
};
export default svc({
  id: "SDL-111",
  lab: "SDLAB",
  title: "API rate-limiting algorithms: token bucket, leaky bucket, fixed & sliding window",
  summary:
    "Replays the same request trace (yours or seeded bursts) through four limiters with equal nominal limits and compares accepted/rejected requests and the worst burst each lets through in any one window.",
  fields: [
    f("limit", "number", 10, "requests per window"),
    f("windowMs", "number", 1000),
    f("timestampsMs", "json", []),
    f("seed", "text", "rl-1"),
    f("requests", "number", 80),
  ],
  run(i) {
    need(i.limit >= 1 && i.windowMs >= 10, "limit>=1, windowMs>=10");
    let T = i.timestampsMs;
    if (!Array.isArray(T) || !T.length) {
      const r = rng(i.seed);
      T = [];
      let t = 0;
      for (let k = 0; k < i.requests; k++) {
        t += r() < 0.15 ? r.int(300, 700) : r.int(5, 60);
        T.push(t);
      } // bursty arrivals
      T.push(i.windowMs - 20, i.windowMs - 10, i.windowMs + 10, i.windowMs + 20);
      T.sort((a, b) => a - b);
    }
    need(
      T.length <= 20000 && T.every((x, k) => Number.isFinite(x) && (k === 0 || x >= T[k - 1])),
      "timestamps must be ascending numbers (<=20000)",
    );
    const rate = i.limit / i.windowMs;
    const algos = {
      "token-bucket": () => {
        let tok = i.limit,
          last = T[0];
        return T.map((t) => {
          tok = Math.min(i.limit, tok + (t - last) * rate);
          last = t;
          if (tok >= 1) {
            tok--;
            return true;
          }
          return false;
        });
      },
      "leaky-bucket": () => {
        let lvl = 0,
          last = T[0];
        return T.map((t) => {
          lvl = Math.max(0, lvl - (t - last) * rate);
          last = t;
          if (lvl + 1 <= i.limit) {
            lvl++;
            return true;
          }
          return false;
        });
      },
      "fixed-window": () => {
        let w = -1,
          c = 0;
        return T.map((t) => {
          const k = Math.floor(t / i.windowMs);
          if (k !== w) {
            w = k;
            c = 0;
          }
          if (c < i.limit) {
            c++;
            return true;
          }
          return false;
        });
      },
      "sliding-log": () => {
        const log = [];
        return T.map((t) => {
          while (log.length && t - log[0] >= i.windowMs) log.shift();
          if (log.length < i.limit) {
            log.push(t);
            return true;
          }
          return false;
        });
      },
    };
    const res = Object.entries(algos).map(([name, fn]) => {
      const d = fn(),
        acc = T.filter((_, k) => d[k]);
      return {
        algorithm: name,
        accepted: d.filter(Boolean).length,
        rejected: d.filter((x) => !x).length,
        acceptedPct: round((d.filter(Boolean).length / T.length) * 100, 1),
        worstBurstInAnyWindow: maxIn(acc, i.windowMs),
        exceedsLimitInSomeWindow: maxIn(acc, i.windowMs) > i.limit,
      };
    });
    return {
      requests: T.length,
      nominalLimit: `${i.limit} per ${i.windowMs} ms`,
      results: res,
      finding: res.find((r) => r.algorithm === "fixed-window").exceedsLimitInSomeWindow
        ? "Fixed window let through more than the limit inside a single rolling window (boundary burst, up to 2x). Use sliding log/counter or token bucket when the limit protects a fragile backend."
        : "No limiter exceeded the nominal rate on this trace; try a burst that straddles a window boundary.",
      svg: barChart({
        title: "Accepted requests",
        labels: res.map((r) => r.algorithm.replace("-", "\n")),
        series: [{ name: "accepted", values: res.map((r) => r.accepted) }],
      }),
    };
  },
});
