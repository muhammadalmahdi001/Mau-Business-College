import { svc, f } from "../../core/define.mjs";
import { need, rng, round } from "../../core/util.mjs";
import { barChart } from "../../core/svg.mjs";
// Application cache with TTL: LRU vs LFU vs FIFO on a Zipf-like or supplied trace, classifying every miss.
const run = (policy, trace, cap, ttl) => {
  const C = new Map();
  let hit = 0,
    cold = 0,
    expired = 0,
    capm = 0,
    ev = 0;
  const seen = new Set();
  for (const { t, key } of trace) {
    const e = C.get(key);
    if (e && t - e.at < ttl * 1000) {
      hit++;
      e.n++;
      e.last = t;
      if (policy === "lru") {
        C.delete(key);
        C.set(key, e);
      }
      continue;
    }
    if (e) {
      expired++;
      C.delete(key);
    } else if (!seen.has(key)) cold++;
    else capm++;
    seen.add(key);
    if (C.size >= cap) {
      let v;
      if (policy === "lfu")
        v = [...C].sort((a, b) => a[1].n - b[1].n || a[1].last - b[1].last)[0][0];
      else v = C.keys().next().value;
      C.delete(v);
      ev++;
    }
    C.set(key, { at: t, n: 1, last: t });
  }
  const n = trace.length;
  return {
    policy,
    hitRatioPct: round((hit / n) * 100, 2),
    hits: hit,
    misses: n - hit,
    coldMisses: cold,
    capacityMisses: capm,
    expiredMisses: expired,
    evictions: ev,
  };
};
export default svc({
  id: "SDL-112",
  lab: "SDLAB",
  title: "Application cache simulator: capacity, TTL and eviction policy",
  summary:
    "Replays a request trace through an in-memory cache with capacity and TTL under LRU, LFU and FIFO, classifying every miss as cold, capacity or expired so learners can size and tune a cache from evidence.",
  fields: [
    f("capacity", "number", 20),
    f("ttlSec", "number", 60),
    f("trace", "json", []),
    f("keys", "number", 100),
    f("requests", "number", 3000),
    f("skew", "number", 1.0, "Zipf skew (0 = uniform)"),
    f("seed", "text", "cache-1"),
  ],
  run(i) {
    need(i.capacity >= 1 && i.ttlSec > 0, "capacity>=1, ttl>0");
    let tr = i.trace;
    if (!Array.isArray(tr) || !tr.length) {
      need(
        i.keys >= 2 && i.keys <= 5000 && i.requests >= 10 && i.requests <= 50000,
        "keys 2-5000, requests 10-50000",
      );
      const r = rng(i.seed),
        w = Array.from({ length: i.keys }, (_, k) => 1 / (k + 1) ** i.skew),
        tot = w.reduce((a, b) => a + b, 0);
      tr = [];
      let t = 0;
      for (let k = 0; k < i.requests; k++) {
        t += r.int(50, 1500);
        let u = r() * tot,
          key = 0;
        while (u > w[key] && key < i.keys - 1) u -= w[key++];
        tr.push({ t, key: `k${key}` });
      }
    }
    const res = ["lru", "lfu", "fifo"].map((p) => run(p, tr, i.capacity, i.ttlSec)),
      best = [...res].sort((a, b) => b.hitRatioPct - a.hitRatioPct)[0];
    return {
      requests: tr.length,
      uniqueKeys: new Set(tr.map((x) => x.key)).size,
      results: res,
      best: best.policy,
      advice:
        best.expiredMisses > best.capacityMisses
          ? "Most avoidable misses are TTL expiries: raise the TTL if data may be stale, or refresh-ahead hot keys."
          : "Most avoidable misses are capacity misses: a larger cache helps more than a smarter policy.",
      svg: barChart({
        title: "Hit ratio % by policy",
        labels: res.map((r) => r.policy),
        series: [{ name: "hit%", values: res.map((r) => r.hitRatioPct) }],
      }),
    };
  },
});
