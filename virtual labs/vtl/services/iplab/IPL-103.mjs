import { svc, f } from "../../core/define.mjs";
import { need, n2ip, parseCidr, cidrStr } from "../../core/util.mjs";
// Route summarisation: removes covered prefixes, merges sibling pairs repeatedly, and computes the single tightest summary + how much extra address space it wrongly claims.
export default svc({
  id: "IPL-103",
  lab: "IPLAB",
  title: "Route summarisation & supernetting",
  summary:
    "Aggregates a list of prefixes into the minimal exact set (sibling merging), computes the single tightest summary route, and quantifies the over-summarisation (addresses advertised but not owned).",
  fields: [
    f("prefixes", "json", [
      "192.168.0.0/24",
      "192.168.1.0/24",
      "192.168.2.0/24",
      "192.168.3.0/24",
      "192.168.6.0/24",
      "192.168.4.0/25",
    ]),
  ],
  run(i) {
    need(Array.isArray(i.prefixes) && i.prefixes.length, "prefixes must be a non-empty array");
    let P = i.prefixes.map((s) => {
      const c = parseCidr(s);
      need(c.net === c.ip, `${s} has host bits set (network is ${n2ip(c.net)}/${c.len})`);
      return c;
    });
    P.sort((a, b) => a.net - b.net || a.len - b.len);
    const dedup = [];
    for (const c of P) if (!dedup.some((d) => c.net >= d.net && c.bcast <= d.bcast)) dedup.push(c);
    P = dedup;
    const merges = [];
    for (let ch = true; ch; ) {
      ch = false;
      P.sort((a, b) => a.net - b.net);
      for (let k = 0; k + 1 < P.length; k++) {
        const a = P[k],
          b = P[k + 1];
        if (
          a.len === b.len &&
          a.len > 0 &&
          b.net === a.bcast + 1 &&
          (a.net & (a.size * 2 - 1)) === 0
        ) {
          const m = parseCidr(`${n2ip(a.net)}/${a.len - 1}`);
          merges.push(`${cidrStr(a)} + ${cidrStr(b)} -> ${cidrStr(m)}`);
          P.splice(k, 2, m);
          ch = true;
          break;
        }
      }
    }
    const lo = P[0].net,
      hi = Math.max(...P.map((p) => p.bcast));
    let len = 32;
    while (len > 0 && lo >>> (32 - len) !== hi >>> (32 - len)) len--;
    const sum = parseCidr(
        `${n2ip(len === 0 ? 0 : ((lo >>> (32 - len)) << (32 - len)) >>> 0)}/${len}`,
      ),
      owned = P.reduce((s, p) => s + p.size, 0),
      waste = sum.size - owned;
    return {
      exactAggregates: P.map(cidrStr),
      mergeSteps: merges,
      routesBefore: i.prefixes.length,
      routesAfter: P.length,
      singleSummary: cidrStr(sum),
      addressesOwned: owned,
      addressesInSummary: sum.size,
      overSummarisedAddresses: waste,
      overSummarisedPct: Math.round((waste / sum.size) * 10000) / 100,
      advice:
        waste === 0
          ? "Exact summary: safe to advertise as one route."
          : `Advertising ${cidrStr(sum)} also attracts traffic for ${waste} addresses you do not own (blackhole risk). Prefer the exact aggregates, or add a discard route for the gaps.`,
    };
  },
});
