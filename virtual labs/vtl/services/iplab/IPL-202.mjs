import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
const ORIGIN = { IGP: 0, EGP: 1, INCOMPLETE: 2 };
export default svc({
  id: "IPL-202",
  lab: "IPLAB",
  title: "BGP best-path selection: step-by-step elimination trace",
  summary:
    "Applies the BGP decision process to candidate routes per prefix: unreachable next hops, highest weight, highest local preference, shortest AS path, lowest origin, lowest MED (only among routes from the same neighbouring AS), eBGP over iBGP, lowest IGP metric and lowest router ID, and reports which routes each step removed and why the winner won.",
  fields: [
    f("routes", "json", [
      {
        prefix: "41.89.0.0/16",
        via: "ISP-A",
        weight: 0,
        localPref: 100,
        asPath: [65001, 65010],
        origin: "IGP",
        med: 50,
        ebgp: true,
        igpMetric: 0,
        routerId: "10.0.0.1",
      },
      {
        prefix: "41.89.0.0/16",
        via: "ISP-B",
        weight: 0,
        localPref: 100,
        asPath: [65002, 65020, 65010],
        origin: "IGP",
        med: 10,
        ebgp: true,
        igpMetric: 0,
        routerId: "10.0.0.2",
      },
      {
        prefix: "41.89.0.0/16",
        via: "ISP-C",
        weight: 0,
        localPref: 100,
        asPath: [65001, 65010],
        origin: "IGP",
        med: 20,
        ebgp: true,
        igpMetric: 0,
        routerId: "10.0.0.3",
      },
      {
        prefix: "196.200.0.0/16",
        via: "IBGP-R2",
        weight: 0,
        localPref: 200,
        asPath: [65003],
        origin: "IGP",
        med: 0,
        ebgp: false,
        igpMetric: 20,
        routerId: "10.0.0.9",
      },
      {
        prefix: "196.200.0.0/16",
        via: "ISP-A",
        weight: 0,
        localPref: 100,
        asPath: [65001, 65003],
        origin: "IGP",
        med: 0,
        ebgp: true,
        igpMetric: 0,
        routerId: "10.0.0.1",
        nextHopReachable: false,
      },
    ]),
  ],
  run(i) {
    need(Array.isArray(i.routes) && i.routes.length, "routes[] required");
    const by = {};
    for (const r of i.routes) {
      need(
        r.prefix && r.via && Array.isArray(r.asPath || []),
        "each route needs prefix, via, asPath[]",
      );
      (by[r.prefix] ||= []).push({
        weight: 0,
        localPref: 100,
        origin: "IGP",
        med: 0,
        ebgp: true,
        igpMetric: 0,
        routerId: "0.0.0.0",
        nextHopReachable: true,
        asPath: [],
        ...r,
      });
    }
    const rid = (s) => s.split(".").reduce((a, x) => a * 256 + +x, 0),
      steps = [
        [
          "next hop unreachable",
          (c) => c.filter((r) => r.nextHopReachable !== false),
          "removed routes whose next hop is unreachable",
        ],
        [
          "highest weight",
          (c) => {
            const m = Math.max(...c.map((r) => r.weight));
            return c.filter((r) => r.weight === m);
          },
        ],
        [
          "highest local preference",
          (c) => {
            const m = Math.max(...c.map((r) => r.localPref));
            return c.filter((r) => r.localPref === m);
          },
        ],
        [
          "shortest AS path",
          (c) => {
            const m = Math.min(...c.map((r) => r.asPath.length));
            return c.filter((r) => r.asPath.length === m);
          },
        ],
        [
          "lowest origin (IGP < EGP < incomplete)",
          (c) => {
            const m = Math.min(...c.map((r) => ORIGIN[r.origin] ?? 2));
            return c.filter((r) => (ORIGIN[r.origin] ?? 2) === m);
          },
        ],
        [
          "lowest MED (same neighbouring AS only)",
          (c) =>
            c.filter(
              (r) => !c.some((o) => o !== r && o.asPath[0] === r.asPath[0] && o.med < r.med),
            ),
        ],
        ["prefer eBGP over iBGP", (c) => (c.some((r) => r.ebgp) ? c.filter((r) => r.ebgp) : c)],
        [
          "lowest IGP metric to next hop",
          (c) => {
            const m = Math.min(...c.map((r) => r.igpMetric));
            return c.filter((r) => r.igpMetric === m);
          },
        ],
        [
          "lowest router ID",
          (c) => {
            const m = Math.min(...c.map((r) => rid(r.routerId)));
            return c.filter((r) => rid(r.routerId) === m).slice(0, 1);
          },
        ],
      ];
    const out = Object.entries(by).map(([prefix, all]) => {
      let c = all,
        decidedBy = null;
      const trace = [];
      for (const [name, fn] of steps) {
        if (c.length <= 1) break;
        const before = c.length,
          next = fn(c);
        if (!next.length) continue;
        const gone = c.filter((r) => !next.includes(r)).map((r) => r.via);
        trace.push({ step: name, survivors: next.map((r) => r.via), eliminated: gone });
        if (gone.length) decidedBy = name;
        c = next;
      }
      if (!c.length) return { prefix, best: null, note: "no usable path" };
      return {
        prefix,
        candidates: all.length,
        best: c[0].via,
        decidedBy: all.length === 1 ? "only candidate" : decidedBy,
        asPath: c[0].asPath,
        trace,
      };
    });
    return {
      prefixes: out.length,
      decisions: out,
      note: 'MED is compared only between paths from the same neighbouring AS unless "always-compare-med" is configured; weight is Cisco-local.',
    };
  },
});
