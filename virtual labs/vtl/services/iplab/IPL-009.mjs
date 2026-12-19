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
export default svc({
  id: "IPL-009",
  lab: "IPLAB",
  title: "Distance-vector (RIP) convergence simulator",
  summary:
    "Runs synchronous RIP rounds on a safe in-memory topology; fail a link and compare convergence with and without split-horizon/poison reverse (count-to-infinity).",
  fields: [
    f("links", "json", [
      ["A", "B"],
      ["B", "C"],
    ]),
    f("failLink", "json", ["B", "C"]),
    f("splitHorizon", "number", 0, "1 = split horizon + poison reverse"),
  ],
  run(i) {
    const INF = 16,
      nodes = [...new Set(i.links.flat())],
      up = i.links.map(([a, b]) => [a, b]);
    const st = Object.fromEntries(
      nodes.map((n) => [
        n,
        Object.fromEntries(nodes.map((d) => [d, d === n ? { m: 0, nh: n } : { m: INF, nh: null }])),
      ]),
    );
    const nb = (links) =>
      Object.fromEntries(
        nodes.map((n) => [
          n,
          links.filter((l) => l.includes(n)).map((l) => l.find((x) => x !== n)),
        ]),
      );
    const converge = (links, label) => {
      const N = nb(links);
      let rounds = 0;
      for (; rounds < 100; rounds++) {
        let changed = false;
        const old = structuredClone(st);
        for (const n of nodes)
          for (const m of N[n])
            for (const d of nodes) {
              if (d === n) continue;
              let adv = old[m][d].m;
              if (i.splitHorizon && old[m][d].nh === n) adv = INF;
              const cand = Math.min(INF, adv + 1),
                cur = st[n][d];
              if (cur.nh === m) {
                if (cur.m !== cand) {
                  st[n][d] = { m: cand, nh: cand >= INF ? null : m };
                  changed = true;
                }
              } else if (cand < cur.m) {
                st[n][d] = { m: cand, nh: m };
                changed = true;
              }
            }
        if (!changed) break;
      }
      return {
        phase: label,
        rounds,
        converged: rounds < 100,
        countToInfinity: rounds > nodes.length + 2,
      };
    };
    const phases = [converge(up, "initial convergence")],
      snap = () =>
        Object.fromEntries(
          nodes.map((n) => [
            n,
            Object.fromEntries(
              Object.entries(st[n]).map(([d, v]) => [
                d,
                v.m >= INF ? "unreachable" : `${v.m} via ${v.nh}`,
              ]),
            ),
          ]),
        );
    const before = snap();
    if (i.failLink && i.failLink.length === 2) {
      const [a, b] = i.failLink;
      need(
        up.some(([x, y]) => (x === a && y === b) || (x === b && y === a)),
        `Link ${a}-${b} does not exist`,
      );
      const rem = up.filter(([x, y]) => !((x === a && y === b) || (x === b && y === a)));
      for (const n of nodes)
        for (const d of nodes)
          if ((n === a && st[n][d].nh === b) || (n === b && st[n][d].nh === a))
            st[n][d] = { m: INF, nh: null };
      phases.push(converge(rem, `after failure of ${a}-${b}`));
    }
    return {
      phases,
      tableBeforeFailure: before,
      tableFinal: snap(),
      lesson: phases[1]?.countToInfinity
        ? "Count-to-infinity occurred: metrics climbed round by round to 16. Enable split horizon."
        : "Network converged without count-to-infinity.",
    };
  },
});
