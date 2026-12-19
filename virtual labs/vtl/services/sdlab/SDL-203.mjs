import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const hf = {
  sum: (k) => [...String(k)].reduce((s, c) => s + c.charCodeAt(0), 0),
  djb2: (k) => [...String(k)].reduce((h, c) => (h * 33 + c.charCodeAt(0)) >>> 0, 5381),
  poly31: (k) => [...String(k)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 0),
};
const h2 = (k, m) => 1 + (hf.sum(k) % (m - 1));
export default svc({
  id: "SDL-203",
  lab: "SDLAB",
  title: "Hash table lab: chaining vs linear/quadratic/double probing, clustering & load factor",
  summary:
    "Inserts the same keys into four collision strategies using a chosen hash function, recording the probe count of every insertion and search, the longest cluster, failed insertions (quadratic probing can miss free slots) and the load factor at which cost explodes.",
  fields: [
    f("keys", "json", [
      "pear",
      "fig",
      "plum",
      "kiwi",
      "lime",
      "date",
      "melon",
      "grape",
      "mango",
      "peach",
    ]),
    f("size", "number", 13),
    f("hash", "text", "djb2", "hash function", ["sum", "djb2", "poly31"]),
  ],
  run(i) {
    const m = i.size;
    need(
      Number.isInteger(m) &&
        m >= 3 &&
        m <= 1009 &&
        Array.isArray(i.keys) &&
        i.keys.length &&
        new Set(i.keys).size === i.keys.length &&
        hf[i.hash],
      "size 3-1009, unique keys, known hash",
    );
    const H = (k) => hf[i.hash](k) % m;
    const open = (next) => {
      const T = Array(m).fill(null),
        probes = [],
        failed = [];
      for (const k of i.keys) {
        let n = 0,
          done = false;
        for (let t = 0; t < m && !done; t++) {
          const s = next(k, t);
          n++;
          if (T[s] === null) {
            T[s] = k;
            done = true;
          }
        }
        if (done) probes.push(n);
        else failed.push(k);
      }
      const search = i.keys
        .filter((k) => !failed.includes(k))
        .map((k) => {
          let n = 0;
          for (let t = 0; t < m; t++) {
            n++;
            if (T[next(k, t)] === k) break;
          }
          return n;
        });
      let run = 0,
        longest = 0;
      for (let s = 0; s < 2 * m; s++) {
        if (T[s % m] !== null) longest = Math.max(longest, ++run);
        else run = 0;
      }
      return {
        table: T.map((x) => x ?? "·"),
        insertProbes: probes,
        avgInsertProbes: probes.length
          ? round(probes.reduce((a, b) => a + b, 0) / probes.length, 2)
          : null,
        avgSearchProbes: search.length
          ? round(search.reduce((a, b) => a + b, 0) / search.length, 2)
          : null,
        longestCluster: Math.min(longest, m),
        failedInsertions: failed,
      };
    };
    const ch = Array.from({ length: m }, () => []);
    for (const k of i.keys) ch[H(k)].push(k);
    const lens = ch.map((c) => c.length),
      searchCost = i.keys.map((k) => ch[H(k)].indexOf(k) + 1),
      n = i.keys.length;
    return {
      loadFactor: round(n / m, 3),
      hashOfEachKey: Object.fromEntries(i.keys.map((k) => [k, H(k)])),
      chaining: {
        buckets: ch.map((c) => c.join(",") || "·"),
        longestChain: Math.max(...lens),
        emptyBuckets: lens.filter((x) => !x).length,
        avgSearchProbes: round(searchCost.reduce((a, b) => a + b, 0) / n, 2),
      },
      linearProbing: open((k, t) => (H(k) + t) % m),
      quadraticProbing: open((k, t) => (H(k) + t * t) % m),
      doubleHashing: open((k, t) => (H(k) + t * h2(k, m)) % m),
      theory: {
        linearUnsuccessfulProbes: round(0.5 * (1 + 1 / (1 - Math.min(n / m, 0.99)) ** 2), 2),
        note: "Expected probes grow sharply as load factor approaches 1: resize (double and rehash) before about 0.7 for open addressing. Use a prime size for double hashing.",
      },
    };
  },
});
