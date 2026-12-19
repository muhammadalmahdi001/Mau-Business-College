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
  id: "IPL-010",
  lab: "IPLAB",
  title: "DHCP scope & lease simulator",
  summary:
    "Processes timed DISCOVER/RENEW/RELEASE events against a scope with exclusions and reservations; shows leases, expiry, exhaustion and scope misconfigurations.",
  fields: [
    f("scope", "json", {
      network: "192.168.50.0/28",
      start: "192.168.50.2",
      end: "192.168.50.8",
      gateway: "192.168.50.1",
      excluded: ["192.168.50.5"],
      leaseSec: 3600,
    }),
    f("reservations", "json", [{ mac: "aa:bb:cc:00:00:01", ip: "192.168.50.7" }]),
    f("events", "json", [
      { t: 0, mac: "aa:bb:cc:00:00:02", type: "DISCOVER" },
      { t: 10, mac: "aa:bb:cc:00:00:01", type: "DISCOVER" },
      { t: 20, mac: "aa:bb:cc:00:00:03", type: "DISCOVER" },
      { t: 30, mac: "aa:bb:cc:00:00:04", type: "DISCOVER" },
      { t: 40, mac: "aa:bb:cc:00:00:05", type: "DISCOVER" },
      { t: 50, mac: "aa:bb:cc:00:00:06", type: "DISCOVER" },
      { t: 60, mac: "aa:bb:cc:00:00:07", type: "DISCOVER" },
      { t: 3700, mac: "aa:bb:cc:00:00:07", type: "DISCOVER" },
    ]),
  ],
  run(i) {
    const S = i.scope,
      net = parseCidr(S.network),
      a = ip2n(S.start),
      b = ip2n(S.end),
      ex = new Set((S.excluded || []).map(ip2n)),
      issues = [];
    need(a <= b, "Pool start must be <= end");
    if (!inNet(a, net) || !inNet(b, net))
      issues.push("Pool range extends outside the scope network");
    if (S.gateway && a <= ip2n(S.gateway) && ip2n(S.gateway) <= b && !ex.has(ip2n(S.gateway)))
      issues.push(
        `Gateway ${S.gateway} lies inside the pool and is not excluded: it may be leased to a client`,
      );
    const res = new Map(i.reservations.map((r) => [r.mac.toLowerCase(), ip2n(r.ip)]));
    for (const [m, ip] of res)
      if (ex.has(ip)) issues.push(`Reservation ${m} uses excluded address ${n2ip(ip)}`);
    const leases = new Map(),
      log = [];
    const pool = [];
    for (let x = a; x <= b; x++) if (!ex.has(x) && ![...res.values()].includes(x)) pool.push(x);
    for (const e of [...i.events].sort((x, y) => x.t - y.t)) {
      for (const [m, l] of leases)
        if (l.exp <= e.t) {
          leases.delete(m);
          log.push({ t: e.t, event: "EXPIRE", mac: m, ip: n2ip(l.ip) });
        }
      const mac = e.mac.toLowerCase(),
        has = leases.get(mac);
      if (e.type === "RELEASE") {
        if (has) {
          leases.delete(mac);
          log.push({ t: e.t, mac, event: "RELEASE", ip: n2ip(has.ip) });
        } else log.push({ t: e.t, mac, event: "RELEASE ignored (no lease)" });
        continue;
      }
      if (has) {
        has.exp = e.t + S.leaseSec;
        log.push({
          t: e.t,
          mac,
          event: e.type === "RENEW" ? "RENEW ACK" : "ACK (existing lease)",
          ip: n2ip(has.ip),
          expires: has.exp,
        });
        continue;
      }
      let ip = res.get(mac);
      if (ip === undefined) {
        const used = new Set([...leases.values()].map((l) => l.ip));
        ip = pool.find((p) => !used.has(p));
      }
      if (ip === undefined || [...leases.values()].some((l) => l.ip === ip)) {
        log.push({ t: e.t, mac, event: "NO OFFER (pool exhausted)" });
        continue;
      }
      leases.set(mac, { ip, exp: e.t + S.leaseSec });
      log.push({
        t: e.t,
        mac,
        event: "OFFER+ACK",
        ip: n2ip(ip),
        expires: e.t + S.leaseSec,
        reserved: res.has(mac),
      });
    }
    return {
      poolSize: pool.length + res.size,
      issues,
      log,
      activeLeases: [...leases].map(([mac, l]) => ({ mac, ip: n2ip(l.ip), expires: l.exp })),
      exhaustedEvents: log.filter((l) => l.event.startsWith("NO OFFER")).length,
    };
  },
});
