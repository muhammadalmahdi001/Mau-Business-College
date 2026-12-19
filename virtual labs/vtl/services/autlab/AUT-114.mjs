import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
import { Bucket } from "../../core/lib/ratelimit.mjs";
import { lineChart } from "../../core/svg.mjs";
export default svc({
  id: "AUT-114",
  lab: "AUTLAB",
  title: "API rate-limit capacity simulator (token bucket) & tuning advice",
  summary:
    "Replays a request-arrival pattern through the same token-bucket implementation used by the gateway, reporting accepted/rejected requests, worst retry-after and fairness per client, and searches for the smallest capacity/refill that keeps legitimate bursts under a rejection target.",
  fields: [
    f("capacity", "number", 30),
    f("refillPerSec", "number", 5),
    f("clients", "json", [
      { id: "class-lab-NAT", requestsPerSec: 4, burstAtSec: 10, burstSize: 60, seconds: 60 },
      { id: "single-user", requestsPerSec: 0.5, burstAtSec: -1, burstSize: 0, seconds: 60 },
      { id: "script-abuser", requestsPerSec: 20, burstAtSec: -1, burstSize: 0, seconds: 60 },
    ]),
    f("targetRejectPct", "number", 2, "for the well-behaved clients"),
    f("wellBehaved", "json", ["class-lab-NAT", "single-user"]),
  ],
  run(i) {
    need(i.capacity >= 1 && i.refillPerSec > 0, "capacity>=1, refill>0");
    const sim = (cap, refill) => {
        let t = 0;
        const b = new Bucket(cap, refill, () => t),
          stats = {},
          series = [];
        const ev = [];
        for (const c of i.clients) {
          stats[c.id] = { sent: 0, ok: 0, rejected: 0, maxRetry: 0 };
          for (let s = 0; s < c.seconds; s += 0.1) {
            const n = Math.floor((s + 0.1) * c.requestsPerSec) - Math.floor(s * c.requestsPerSec);
            for (let k = 0; k < n; k++) ev.push([s + k * 0.01, c.id]);
          }
          if (c.burstAtSec >= 0)
            for (let k = 0; k < c.burstSize; k++) ev.push([c.burstAtSec + k * 0.005, c.id]);
        }
        ev.sort((a, b) => a[0] - b[0]);
        for (const [ts, id] of ev) {
          t = ts * 1000;
          const r = b.take(id, 1),
            st = stats[id];
          st.sent++;
          if (r.ok) st.ok++;
          else {
            st.rejected++;
            st.maxRetry = Math.max(st.maxRetry, r.retryAfterSec);
          }
        }
        return stats;
      },
      base = sim(i.capacity, i.refillPerSec),
      rej = (st, ids) => {
        const tot = ids.reduce((a, k) => a + st[k].sent, 0),
          r = ids.reduce((a, k) => a + st[k].rejected, 0);
        return tot ? (r / tot) * 100 : 0;
      };
    let rec = null;
    for (const cap of [10, 20, 30, 40, 60, 80, 120, 200]) {
      for (const rf of [1, 2, 5, 10]) {
        if (rej(sim(cap, rf), i.wellBehaved) <= i.targetRejectPct) {
          const abuser = i.clients
            .filter((c) => !i.wellBehaved.includes(c.id))
            .map((c) => ({
              client: c.id,
              rejectedPct: round((sim(cap, rf)[c.id].rejected / sim(cap, rf)[c.id].sent) * 100, 1),
            }));
          rec = {
            capacity: cap,
            refillPerSec: rf,
            wellBehavedRejectPct: round(rej(sim(cap, rf), i.wellBehaved), 2),
            abusiveClientsStillLimited: abuser,
          };
          break;
        }
      }
      if (rec) break;
    }
    const labels = Object.keys(base);
    return {
      current: {
        capacity: i.capacity,
        refillPerSec: i.refillPerSec,
        perClient: Object.fromEntries(
          Object.entries(base).map(([k, v]) => [
            k,
            { ...v, rejectedPct: round((v.rejected / v.sent) * 100, 1) },
          ]),
        ),
        wellBehavedRejectPct: round(rej(base, i.wellBehaved), 2),
        meetsTarget: rej(base, i.wellBehaved) <= i.targetRejectPct,
      },
      recommended:
        rec ||
        "no tested setting meets the target: raise limits or split clients by user instead of by IP",
      insight:
        "A shared NAT address (a whole lab behind one IP) needs a larger bucket than one user; key the limit on the authenticated user, not just the address.",
      svg: lineChart({
        title: "Requests sent vs rejected per client",
        xs: labels,
        series: [
          { name: "sent", values: labels.map((k) => base[k].sent) },
          { name: "rejected", values: labels.map((k) => base[k].rejected) },
        ],
      }),
    };
  },
});
