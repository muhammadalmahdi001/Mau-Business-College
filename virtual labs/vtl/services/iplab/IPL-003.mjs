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
  id: "IPL-003",
  lab: "IPLAB",
  title: "IPv4 subnetting engine",
  summary:
    "Computes network, broadcast, mask, wildcard, host range and optionally divides the block into equal subnets.",
  fields: [
    f("cidr", "text", "172.16.35.77/20"),
    f("newPrefix", "number", 22, "split into /prefix (0 = none)"),
  ],
  run(i) {
    const c = parseCidr(i.cidr),
      usable = c.len >= 31 ? (c.len === 31 ? 2 : 1) : c.size - 2,
      o1 = c.net >>> 24;
    const out = {
      network: n2ip(c.net),
      prefix: c.len,
      mask: n2ip(c.mask),
      wildcard: n2ip(~c.mask >>> 0),
      broadcast: n2ip(c.bcast),
      firstHost: c.len >= 31 ? n2ip(c.net) : n2ip(c.net + 1),
      lastHost: c.len >= 31 ? n2ip(c.bcast) : n2ip(c.bcast - 1),
      totalAddresses: c.size,
      usableHosts: usable,
      classful: o1 < 128 ? "A" : o1 < 192 ? "B" : o1 < 224 ? "C" : o1 < 240 ? "D (multicast)" : "E",
      private: [["10.0.0.0/8"], ["172.16.0.0/12"], ["192.168.0.0/16"]].some(([p]) =>
        inNet(c.ip, parseCidr(p)),
      ),
      maskBinary: n2ip(c.mask)
        .split(".")
        .map((x) => (+x).toString(2).padStart(8, "0"))
        .join("."),
    };
    const np = Math.trunc(i.newPrefix);
    if (np) {
      need(np > c.len && np <= 32, `newPrefix must be > ${c.len} and <= 32`);
      const n = 2 ** (np - c.len);
      out.subnetCount = n;
      out.subnets = Array.from({ length: Math.min(n, 64) }, (_, k) => {
        const s = parseCidr(`${n2ip(c.net + k * 2 ** (32 - np))}/${np}`);
        return {
          cidr: cidrStr(s),
          first: n2ip(s.net + (np >= 31 ? 0 : 1)),
          last: n2ip(s.bcast - (np >= 31 ? 0 : 1)),
          broadcast: n2ip(s.bcast),
        };
      });
      if (n > 64) out.note = `Showing first 64 of ${n} subnets`;
    }
    return out;
  },
});
