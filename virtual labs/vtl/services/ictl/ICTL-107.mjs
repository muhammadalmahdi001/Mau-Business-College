import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
// File allocation on a block device: contiguous (first-fit), linked, indexed. Shows external fragmentation, internal waste, pointer overhead.
const mk = (N) => Array(N).fill(null);
const alloc = {
  contiguous: (D, name, n) => {
    let run = 0;
    for (let k = 0; k < D.length; k++) {
      run = D[k] === null ? run + 1 : 0;
      if (run === n) {
        for (let j = k - n + 1; j <= k; j++) D[j] = name;
        return { blocks: n, overhead: 0 };
      }
    }
    return null;
  },
  linked: (D, name, n, bs) => {
    const payload = bs - 4,
      need_ = Math.ceil((n * bs) / payload);
    return take(D, name, need_, need_ - n);
  },
  indexed: (D, name, n, bs) => {
    const entries = Math.floor(bs / 4);
    if (n > entries)
      return {
        fail: `file needs ${n} blocks but one index block holds ${entries} pointers (max ${entries * bs} bytes)`,
      };
    return take(D, name, n + 1, 1);
  },
};
function take(D, name, k, overhead) {
  const free = D.map((x, j) => (x === null ? j : -1)).filter((j) => j >= 0);
  if (free.length < k) return null;
  free.slice(0, k).forEach((j) => (D[j] = name));
  return { blocks: k, overhead };
}
export default svc({
  id: "ICTL-107",
  lab: "ICTL",
  title: "File-allocation simulator: contiguous vs linked vs indexed",
  summary:
    "Replays create/delete operations on a small disk under three allocation methods and reports failures caused by external fragmentation, internal waste in last blocks, pointer overhead and the largest free run.",
  fields: [
    f("blocks", "number", 40),
    f("blockBytes", "number", 1024),
    f("ops", "json", [
      { op: "create", name: "A", bytes: 8000 },
      { op: "create", name: "B", bytes: 6000 },
      { op: "create", name: "C", bytes: 9000 },
      { op: "create", name: "D", bytes: 5000 },
      { op: "delete", name: "A" },
      { op: "delete", name: "C" },
      { op: "create", name: "E", bytes: 14000 },
      { op: "create", name: "F", bytes: 3000 },
    ]),
  ],
  run(i) {
    need(
      i.blocks >= 8 && i.blocks <= 5000 && [512, 1024, 2048, 4096].includes(i.blockBytes),
      "blocks 8-5000, blockBytes 512/1024/2048/4096",
    );
    const out = {};
    for (const m of Object.keys(alloc)) {
      const D = mk(i.blocks),
        files = {},
        log = [];
      for (const o of i.ops) {
        if (o.op === "create") {
          need(o.bytes > 0, `${o.name}: bytes>0`);
          const n = Math.ceil(o.bytes / i.blockBytes),
            r = alloc[m](D, o.name, n, i.blockBytes);
          if (!r || r.fail) {
            const freeN = D.filter((x) => x === null).length;
            log.push({
              op: `create ${o.name}`,
              result: "FAILED",
              reason:
                r?.fail ||
                (m === "contiguous" && freeN >= n
                  ? `external fragmentation: ${freeN} free blocks exist but no run of ${n}`
                  : `only ${freeN} free blocks`),
            });
          } else {
            files[o.name] = { bytes: o.bytes, blocks: r.blocks, overhead: r.overhead };
            log.push({ op: `create ${o.name}`, result: "OK", blocks: r.blocks });
          }
        } else {
          need(files[o.name], `delete ${o.name}: no such file`);
          D.forEach((x, k) => {
            if (x === o.name) D[k] = null;
          });
          delete files[o.name];
          log.push({ op: `delete ${o.name}`, result: "OK" });
        }
      }
      let run = 0,
        big = 0;
      D.forEach((x) => {
        run = x === null ? run + 1 : 0;
        big = Math.max(big, run);
      });
      const free = D.filter((x) => x === null).length,
        internal = Object.values(files).reduce(
          (s, x) => s + (x.blocks - x.overhead) * i.blockBytes - x.bytes,
          0,
        );
      out[m] = {
        log,
        failures: log.filter((l) => l.result === "FAILED").length,
        freeBlocks: free,
        largestFreeRun: big,
        externalFragmentationPct: free ? round((1 - big / free) * 100, 1) : 0,
        internalWasteBytes: internal,
        pointerOverheadBlocks: Object.values(files).reduce((s, x) => s + x.overhead, 0),
        map: D.map((x) => (x ? x[0] : ".")).join(""),
      };
    }
    return {
      methods: out,
      lesson:
        "Contiguous allocation is fastest to read but suffers external fragmentation; linked needs no contiguity but is slow for random access and loses payload to pointers; indexed supports random access at the cost of an index block and a maximum file size.",
    };
  },
});
