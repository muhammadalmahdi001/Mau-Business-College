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
  id: "IPL-012",
  lab: "IPLAB",
  title: "NAT / PAT translation simulator",
  summary:
    "Builds a translation table for static NAT, dynamic NAT (pool) or PAT (overload); shows port allocation, reuse, timeouts and exhaustion drops.",
  fields: [
    f("mode", "text", "pat", "pat | dynamic | static"),
    f("inside", "text", "192.168.1.0/24"),
    f("outside", "json", ["203.0.113.10"]),
    f("static", "json", [{ inside: "192.168.1.10", outside: "203.0.113.10" }]),
    f("portRange", "json", [1024, 1027]),
    f("timeout", "number", 300),
    f("flows", "json", [
      { t: 0, src: "192.168.1.20", sport: 5000, dst: "8.8.8.8", dport: 53 },
      { t: 1, src: "192.168.1.21", sport: 5000, dst: "8.8.8.8", dport: 53 },
      { t: 2, src: "192.168.1.20", sport: 5000, dst: "1.1.1.1", dport: 53 },
      { t: 3, src: "192.168.1.22", sport: 4000, dst: "8.8.8.8", dport: 443 },
      { t: 4, src: "192.168.1.23", sport: 4001, dst: "8.8.8.8", dport: 443 },
      { t: 5, src: "192.168.1.24", sport: 4002, dst: "8.8.8.8", dport: 443 },
      { t: 400, src: "192.168.1.24", sport: 4002, dst: "8.8.8.8", dport: 443 },
      { t: 6, src: "10.9.9.9", sport: 1, dst: "8.8.8.8", dport: 53 },
    ]),
  ],
  run(i) {
    need(["pat", "dynamic", "static"].includes(i.mode), "mode must be pat, dynamic or static");
    const inside = parseCidr(i.inside),
      out = i.outside.map((x) => (ip2n(x), x)),
      [p0, p1] = i.portRange,
      table = [],
      log = [],
      stat = new Map(i.static.map((s) => [ip2n(s.inside), s.outside]));
    for (const fl of [...i.flows].sort((a, b) => a.t - b.t)) {
      for (let k = table.length - 1; k >= 0; k--)
        if (fl.t - table[k].last > i.timeout) {
          log.push({
            t: fl.t,
            event: "timeout",
            entry: `${table[k].insideIp}:${table[k].insidePort} ↔ ${table[k].outsideIp}:${table[k].outsidePort}`,
          });
          table.splice(k, 1);
        }
      const s = ip2n(fl.src);
      if (!inNet(s, inside)) {
        log.push({
          t: fl.t,
          flow: `${fl.src}:${fl.sport}`,
          result: "not translated (source outside NAT inside range) - dropped by policy",
        });
        continue;
      }
      if (i.mode === "static") {
        const o = stat.get(s);
        log.push(
          o
            ? { t: fl.t, flow: `${fl.src}:${fl.sport}`, result: `static 1:1 → ${o}:${fl.sport}` }
            : { t: fl.t, flow: `${fl.src}:${fl.sport}`, result: "no static mapping - dropped" },
        );
        continue;
      }
      let e = table.find(
        (x) =>
          x.insideIp === fl.src &&
          x.insidePort === fl.sport &&
          x.dst === fl.dst &&
          x.dport === fl.dport,
      );
      if (e) {
        e.last = fl.t;
        log.push({
          t: fl.t,
          flow: `${fl.src}:${fl.sport}`,
          result: `reused ${e.outsideIp}:${e.outsidePort}`,
        });
        continue;
      }
      if (i.mode === "dynamic") {
        const free = out.find(
            (o) => !table.some((x) => x.outsideIp === o && x.insideIp !== fl.src),
          ),
          mine = table.find((x) => x.insideIp === fl.src);
        const oip = mine ? mine.outsideIp : free;
        if (!oip) {
          log.push({
            t: fl.t,
            flow: `${fl.src}:${fl.sport}`,
            result: "DROP: dynamic pool exhausted",
          });
          continue;
        }
        e = {
          insideIp: fl.src,
          insidePort: fl.sport,
          outsideIp: oip,
          outsidePort: fl.sport,
          dst: fl.dst,
          dport: fl.dport,
          last: fl.t,
        };
      } else {
        let found = null;
        for (const o of out) {
          for (let p = p0; p <= p1 && !found; p++)
            if (!table.some((x) => x.outsideIp === o && x.outsidePort === p)) found = [o, p];
          if (found) break;
        }
        if (!found) {
          log.push({
            t: fl.t,
            flow: `${fl.src}:${fl.sport}`,
            result: "DROP: PAT port range exhausted",
          });
          continue;
        }
        e = {
          insideIp: fl.src,
          insidePort: fl.sport,
          outsideIp: found[0],
          outsidePort: found[1],
          dst: fl.dst,
          dport: fl.dport,
          last: fl.t,
        };
      }
      table.push(e);
      log.push({
        t: fl.t,
        flow: `${fl.src}:${fl.sport}`,
        result: `translated → ${e.outsideIp}:${e.outsidePort}`,
      });
    }
    return {
      translationTable: table,
      log,
      drops: log.filter((l) => String(l.result).includes("DROP")).length,
    };
  },
});
