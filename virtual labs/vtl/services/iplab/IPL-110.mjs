import { svc, f } from "../../core/define.mjs";
import { need, ip2n, maskLen, parseCidr, inNet, n2ip } from "../../core/util.mjs";
// ARP resolution with cache ageing, gateway selection, duplicate-IP and spoofing detection.
export default svc({
  id: "IPL-110",
  lab: "IPLAB",
  title: "ARP resolution & cache simulator (gateway choice, duplicate IP, spoofing)",
  summary:
    "Plays a traffic script through hosts with masks and gateways: decides direct vs via-gateway delivery, emits the who-has / is-at frames, ages the ARP cache and flags duplicate IPs and conflicting replies (ARP spoofing indicator).",
  fields: [
    f("hosts", "json", [
      {
        name: "PC1",
        ip: "192.168.1.10",
        mask: "255.255.255.0",
        mac: "aa:aa:aa:00:00:01",
        gw: "192.168.1.1",
      },
      {
        name: "PC2",
        ip: "192.168.1.20",
        mask: "255.255.255.0",
        mac: "aa:aa:aa:00:00:02",
        gw: "192.168.1.1",
      },
      { name: "R1", ip: "192.168.1.1", mask: "255.255.255.0", mac: "bb:bb:bb:00:00:01" },
      { name: "ROGUE", ip: "192.168.1.20", mask: "255.255.255.0", mac: "ee:ee:ee:00:00:66" },
    ]),
    f("cacheTtlSec", "number", 60),
    f("script", "json", [
      { t: 0, from: "PC1", toIp: "192.168.1.20" },
      { t: 5, from: "PC1", toIp: "192.168.1.20" },
      { t: 30, from: "PC1", toIp: "10.0.0.5" },
      { t: 100, from: "PC1", toIp: "192.168.1.20" },
    ]),
  ],
  run(i) {
    need(Array.isArray(i.hosts) && Array.isArray(i.script), "hosts and script must be arrays");
    const H = Object.fromEntries(
        i.hosts.map((h) => {
          ip2n(h.ip);
          maskLen(h.mask);
          return [h.name, h];
        }),
      ),
      byIp = {};
    i.hosts.forEach((h) => (byIp[h.ip] ||= []).push(h));
    const dup = Object.entries(byIp)
        .filter(([, v]) => v.length > 1)
        .map(([ip, v]) => ({ ip, claimedBy: v.map((x) => `${x.name} (${x.mac})`) })),
      cache = {},
      frames = [],
      log = [];
    for (const s of [...i.script].sort((a, b) => a.t - b.t)) {
      const h = H[s.from];
      need(h, `unknown host ${s.from}`);
      const same = inNet(ip2n(s.toIp), parseCidr(`${h.ip}/${maskLen(h.mask)}`)),
        nextHop = same ? s.toIp : h.gw;
      if (!nextHop) {
        log.push({
          t: s.t,
          from: s.from,
          to: s.toIp,
          result: "FAIL: destination off-subnet and no default gateway configured",
        });
        continue;
      }
      const C = (cache[s.from] ||= {}),
        e = C[nextHop];
      if (e && s.t - e.at < i.cacheTtlSec) {
        log.push({
          t: s.t,
          from: s.from,
          to: s.toIp,
          delivery: same ? "direct" : "via gateway",
          arp: "cache HIT",
          mac: e.mac,
        });
        continue;
      }
      const owners = byIp[nextHop] || [];
      frames.push({
        t: s.t,
        frame: `ARP who-has ${nextHop}? tell ${h.ip}`,
        dst: "ff:ff:ff:ff:ff:ff (broadcast)",
      });
      if (!owners.length) {
        log.push({
          t: s.t,
          from: s.from,
          to: s.toIp,
          delivery: same ? "direct" : "via gateway",
          arp: "no reply",
          result: "FAIL: nobody owns " + nextHop,
        });
        continue;
      }
      owners.forEach((o) =>
        frames.push({
          t: s.t,
          frame: `ARP reply ${nextHop} is-at ${o.mac}`,
          dst: h.mac,
          from: o.name,
        }),
      );
      const first = owners[0];
      C[nextHop] = { mac: first.mac, at: s.t };
      log.push({
        t: s.t,
        from: s.from,
        to: s.toIp,
        delivery: same ? "direct" : "via gateway",
        arp: `cache MISS${e ? " (expired)" : ""}`,
        mac: first.mac,
        ...(owners.length > 1
          ? { warning: `${owners.length} different MACs answered: duplicate IP or ARP spoofing` }
          : {}),
      });
    }
    return {
      log,
      frames,
      finalCaches: cache,
      duplicateIps: dup,
      securityVerdict: dup.length
        ? "ALERT: conflicting ARP replies. Investigate the rogue MAC, enable DHCP snooping + Dynamic ARP Inspection on access switches."
        : "No conflicts observed.",
    };
  },
});
