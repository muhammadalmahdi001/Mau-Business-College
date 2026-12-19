import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const run = (mem, ops, strat) => {
  let free = [[0, mem]],
    used = new Map(),
    last = 0;
  const log = [];
  for (const o of ops) {
    if (o.op === "alloc") {
      const c = free.map((b, k) => ({ b, k })).filter((x) => x.b[1] >= o.size);
      let pick;
      if (strat === "first-fit") pick = c[0];
      else if (strat === "best-fit") pick = c.sort((a, b) => a.b[1] - b.b[1] || a.k - b.k)[0];
      else if (strat === "worst-fit") pick = c.sort((a, b) => b.b[1] - a.b[1] || a.k - b.k)[0];
      else pick = c.find((x) => x.k >= last) || c[0];
      if (!pick) {
        log.push({
          op: `alloc ${o.id} (${o.size})`,
          result: "FAILED",
          largestHole: Math.max(0, ...free.map((b) => b[1])),
          totalFree: free.reduce((s, b) => s + b[1], 0),
        });
        continue;
      }
      const [s, l] = pick.b;
      used.set(o.id, [s, o.size]);
      if (l === o.size) free.splice(pick.k, 1);
      else free[pick.k] = [s + o.size, l - o.size];
      last = pick.k;
      log.push({ op: `alloc ${o.id} (${o.size})`, result: `at ${s}` });
    } else {
      const u = used.get(o.id);
      if (!u) {
        log.push({ op: `free ${o.id}`, result: "ignored: unknown id" });
        continue;
      }
      used.delete(o.id);
      free.push([u[0], u[1]]);
      free.sort((a, b) => a[0] - b[0]);
      const m = [];
      for (const b of free) {
        const p = m.at(-1);
        if (p && p[0] + p[1] === b[0]) p[1] += b[1];
        else m.push([...b]);
      }
      free = m;
      log.push({
        op: `free ${o.id}`,
        result: `holes now ${free.map((b) => `${b[0]}+${b[1]}`).join(" ")}`,
      });
    }
  }
  const tf = free.reduce((s, b) => s + b[1], 0),
    lg = Math.max(0, ...free.map((b) => b[1]));
  return {
    strategy: strat,
    failedAllocations: log.filter((l) => l.result === "FAILED").length,
    freeHoles: free.map((b) => `${b[0]}+${b[1]}`),
    totalFree: tf,
    largestHole: lg,
    externalFragmentationPct: tf ? round((1 - lg / tf) * 100, 1) : 0,
    log,
  };
};
export default svc({
  id: "SDL-208",
  lab: "SDLAB",
  title: "Memory allocator simulator: first/best/worst/next-fit with coalescing and fragmentation",
  summary:
    'Replays an allocate/free script against a contiguous memory of fixed size under four placement strategies, coalescing adjacent free blocks, and compares failed allocations, hole layout and external fragmentation so learners see why a fit that "should" work fails.',
  fields: [
    f("memory", "number", 1000),
    f("script", "json", [
      { op: "alloc", id: "A", size: 200 },
      { op: "alloc", id: "B", size: 150 },
      { op: "alloc", id: "C", size: 300 },
      { op: "alloc", id: "D", size: 100 },
      { op: "free", id: "B" },
      { op: "free", id: "D" },
      { op: "alloc", id: "E", size: 120 },
      { op: "alloc", id: "F", size: 400 },
      { op: "alloc", id: "G", size: 250 },
    ]),
  ],
  run(i) {
    need(
      i.memory > 0 &&
        Array.isArray(i.script) &&
        i.script.length &&
        i.script.every(
          (o) => (o.op === "alloc" && o.size > 0 && o.id) || (o.op === "free" && o.id),
        ),
      "script: alloc{id,size>0} / free{id}",
    );
    const r = ["first-fit", "best-fit", "worst-fit", "next-fit"].map((s) =>
      run(i.memory, i.script, s),
    );
    const best = [...r].sort(
      (a, b) =>
        a.failedAllocations - b.failedAllocations ||
        a.externalFragmentationPct - b.externalFragmentationPct,
    )[0].strategy;
    return {
      memory: i.memory,
      results: r,
      bestForThisScript: best,
      lesson:
        "No placement rule always wins. Fragmentation can leave enough total free memory but no hole big enough; compaction or paging avoids it.",
    };
  },
});
