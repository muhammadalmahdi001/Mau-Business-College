import { svc, f } from "../../core/define.mjs";
import {
  need,
  ip2n,
  n2ip,
  maskOf,
  maskLen,
  parseCidr,
  inNet,
  cidrStr,
  round,
  sum,
  rng,
  sha,
  VErr,
} from "../../core/util.mjs";
const PAIRS = [
  [1, 2],
  [3, 6],
  [4, 5],
  [7, 8],
];
export default svc({
  id: "IPL-025",
  lab: "IPLAB",
  title: "Cable tester / wire-map diagnostic workbench",
  summary:
    "Interprets an 8-pin wire map (open, short, crossed, reversed pair, split pair, crossover) and permanent-link length against Cat5e/6 limits.",
  fields: [
    f(
      "wiremap",
      "json",
      [1, 2, 3, 4, 5, 6, 7, 8],
      "remote pin for each local pin 1-8 (null = open)",
    ),
    f("shorts", "json", [], "pin groups shorted together, e.g. [[4,5]]"),
    f("lengthM", "number", 72),
  ],
  run(i) {
    const m = i.wiremap;
    need(Array.isArray(m) && m.length === 8, "wiremap needs 8 entries");
    const faults = [],
      ok = [];
    m.forEach((r, k) => {
      if (r === null)
        faults.push({ type: "OPEN", pin: k + 1, detail: `pin ${k + 1} has no continuity` });
      else need(Number.isInteger(r) && r >= 1 && r <= 8, "remote pins must be 1-8 or null");
    });
    const used = m.filter((x) => x !== null);
    [...new Set(used.filter((x, k) => used.indexOf(x) !== k))].forEach((r) =>
      faults.push({
        type: "MISWIRE",
        detail: `remote pin ${r} reached from more than one local pin`,
      }),
    );
    for (const g of i.shorts || [])
      faults.push({
        type: "SHORT",
        pins: g,
        detail: `pins ${g.join(" & ")} are electrically connected`,
      });
    const straight = m.every((r, k) => r === k + 1),
      xover = m.join() === [3, 6, 1, 4, 5, 2, 7, 8].join();
    for (const [a, b] of PAIRS) {
      const ra = m[a - 1],
        rb = m[b - 1];
      if (ra === null || rb === null) continue;
      const set = [ra, rb].sort().join();
      if (!PAIRS.some((p) => p.join() === set)) {
        if (!xover)
          faults.push({
            type: "SPLIT_PAIR",
            pins: [a, b],
            detail: `pins ${a},${b} (one twisted pair) land on remote ${ra},${rb} which are not a pair: crosstalk/NEXT failure even though continuity passes`,
          });
      } else if (ra > rb && !xover && !(ra === b && rb === a && false))
        faults.push({
          type: "REVERSED_PAIR",
          pins: [a, b],
          detail: `pair ${a}/${b} is reversed (tip/ring swapped)`,
        });
    }
    if (i.lengthM > 100)
      faults.push({ type: "LENGTH", detail: `${i.lengthM} m exceeds the 100 m channel limit` });
    else if (i.lengthM > 90)
      faults.push({
        type: "LENGTH_WARN",
        detail: `${i.lengthM} m exceeds the 90 m permanent-link limit (OK only if patch cords included in 100 m)`,
      });
    const hard = faults.filter((x) => x.type !== "LENGTH_WARN");
    return {
      classification: !hard.length
        ? straight
          ? "Straight-through (T568 both ends) - PASS"
          : xover
            ? "Crossover (T568A↔T568B) - PASS for switch-to-switch/PC-to-PC"
            : "Valid pair mapping, non-standard"
        : "FAIL",
      faults,
      pass: hard.length === 0,
    };
  },
});
