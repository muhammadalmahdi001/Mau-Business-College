import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const sim = (trace, sets, ways, bs, pol) => {
  const S = Array.from({ length: sets }, () => []);
  let hits = 0;
  const out = [];
  for (const a of trace) {
    const blk = Math.floor(a / bs),
      set = blk % sets,
      row = S[set],
      k = row.indexOf(blk);
    if (k >= 0) {
      hits++;
      if (pol === "LRU") {
        row.splice(k, 1);
        row.push(blk);
      }
      out.push("H");
    } else {
      if (row.length >= ways) row.shift();
      row.push(blk);
      out.push("M");
    }
  }
  return { hits, out };
};
export default svc({
  id: "ICTL-201",
  lab: "ICTL",
  title:
    "CPU cache simulator: direct-mapped / set-associative, LRU vs FIFO, 3C miss classification & AMAT",
  summary:
    "Replays a memory-address trace through a configurable cache, marks every access hit or miss, classifies misses as compulsory, capacity or conflict (by comparing with a fully associative cache of the same size), computes hit rate and average memory access time, and compares associativities on the same trace.",
  fields: [
    f("trace", "json", [0, 4, 8, 12, 64, 128, 0, 4, 64, 128, 0, 192, 256, 0, 64, 128, 192, 256, 0]),
    f("cacheBytes", "number", 128),
    f("blockBytes", "number", 16),
    f("ways", "number", 1),
    f("policy", "text", "LRU", "replacement", ["LRU", "FIFO"]),
    f("hitTimeNs", "number", 1),
    f("missPenaltyNs", "number", 60),
  ],
  run(i) {
    need(
      Array.isArray(i.trace) &&
        i.trace.length >= 4 &&
        i.trace.length <= 20000 &&
        i.trace.every((a) => Number.isInteger(a) && a >= 0),
      "trace of non-negative integer byte addresses",
    );
    const isP2 = (n) => n > 0 && (n & (n - 1)) === 0;
    need(
      isP2(i.cacheBytes) &&
        isP2(i.blockBytes) &&
        isP2(i.ways) &&
        i.blockBytes <= i.cacheBytes &&
        i.ways <= i.cacheBytes / i.blockBytes,
      "cache, block and ways must be powers of two; ways <= number of blocks",
    );
    const nb = i.cacheBytes / i.blockBytes,
      sets = nb / i.ways,
      main = sim(i.trace, sets, i.ways, i.blockBytes, i.policy),
      full = sim(i.trace, 1, nb, i.blockBytes, "LRU"),
      seen = new Set();
    let comp = 0,
      cap = 0,
      conf = 0;
    i.trace.forEach((a, k) => {
      const blk = Math.floor(a / i.blockBytes);
      if (main.out[k] === "M") {
        if (!seen.has(blk)) comp++;
        else if (full.out[k] === "M") cap++;
        else conf++;
      }
      seen.add(blk);
    });
    const N = i.trace.length,
      hr = main.hits / N,
      amat = i.hitTimeNs + (1 - hr) * i.missPenaltyNs,
      cmp = [1, 2, 4, 8]
        .filter((w) => w <= nb)
        .map((w) => {
          const r = sim(i.trace, nb / w, w, i.blockBytes, i.policy);
          return {
            ways: w,
            label: w === 1 ? "direct-mapped" : `${w}-way`,
            hitRatePct: round((r.hits / N) * 100, 1),
          };
        });
    return {
      geometry: {
        blocks: nb,
        sets,
        ways: i.ways,
        offsetBits: Math.log2(i.blockBytes),
        indexBits: Math.log2(sets),
        tagBitsFor32BitAddress: 32 - Math.log2(i.blockBytes) - Math.log2(sets),
      },
      accesses: N,
      hits: main.hits,
      misses: N - main.hits,
      hitRatePct: round(hr * 100, 1),
      accessPattern: main.out.join(""),
      missTypes: { compulsory: comp, capacity: cap, conflict: conf },
      amatNs: round(amat, 2),
      speedupVsNoCache: round(i.missPenaltyNs / amat, 2),
      compareAssociativity: cmp,
      reading:
        conf > 0
          ? "Conflict misses vanish when associativity rises: addresses mapping to the same set are evicting each other."
          : "No conflict misses: remaining misses are first touches or the working set exceeds the cache.",
      formula: "AMAT = hit time + miss rate x miss penalty",
    };
  },
});
