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
const parse6 = (s) => {
  s = String(s).trim().toLowerCase();
  need(/^[0-9a-f:]+$/.test(s) && !s.includes(":::"), `Invalid IPv6 address: ${s}`);
  const halves = s.split("::");
  need(halves.length <= 2, "Only one :: allowed");
  const g = (x) => (x ? x.split(":") : []);
  const a = g(halves[0]),
    b = halves.length === 2 ? g(halves[1]) : [];
  if (halves.length === 1) need(a.length === 8, "IPv6 needs 8 groups (or use ::)");
  else need(a.length + b.length <= 7, "Too many groups around ::");
  const groups =
    halves.length === 1 ? a : [...a, ...Array(8 - a.length - b.length).fill("0"), ...b];
  need(
    groups.every((x) => /^[0-9a-f]{1,4}$/.test(x)),
    "Each IPv6 group must be 1-4 hex digits",
  );
  return groups.reduce((n, x) => (n << 16n) | BigInt(parseInt(x, 16)), 0n);
};
const groups = (n) =>
  Array.from({ length: 8 }, (_, k) => Number((n >> BigInt(16 * (7 - k))) & 0xffffn));
const compress = (n) => {
  const g = groups(n).map((x) => x.toString(16));
  let best = [-1, 0],
    cur = [-1, 0];
  g.forEach((x, k) => {
    if (x === "0") {
      if (cur[0] < 0) cur = [k, 1];
      else cur[1]++;
      if (cur[1] > best[1]) best = [...cur];
    } else cur = [-1, 0];
  });
  if (best[1] < 2) return g.join(":");
  const l = g.slice(0, best[0]).join(":"),
    r = g.slice(best[0] + best[1]).join(":");
  return `${l}::${r}`;
};
export default svc({
  id: "IPL-004",
  lab: "IPLAB",
  title: "IPv6 addressing & configuration",
  summary:
    "Expands/compresses IPv6 (RFC 5952), classifies the address, computes the prefix network, /64 subnet count and EUI-64 interface ID.",
  fields: [
    f("address", "text", "2001:0db8:0000:0000:0000:ff00:0042:8329"),
    f("prefix", "number", 48),
    f("mac", "text", "00:1A:2B:3C:4D:5E", "MAC for EUI-64 (optional)"),
  ],
  run(i) {
    const n = parse6(i.address),
      p = Math.trunc(i.prefix);
    need(p >= 0 && p <= 128, "prefix must be 0-128");
    const mask = p === 0 ? 0n : ((1n << 128n) - 1n) ^ ((1n << BigInt(128 - p)) - 1n),
      net = n & mask,
      top = groups(n)[0];
    const type =
      n === 0n
        ? "unspecified (::)"
        : n === 1n
          ? "loopback (::1)"
          : (top & 0xffc0) === 0xfe80
            ? "link-local (fe80::/10)"
            : (top & 0xfe00) === 0xfc00
              ? "unique local (fc00::/7)"
              : (top & 0xff00) === 0xff00
                ? "multicast (ff00::/8)"
                : (top & 0xe000) === 0x2000
                  ? "global unicast (2000::/3)"
                  : top === 0x2001
                    ? "documentation"
                    : "other/reserved";
    const out = {
      expanded: groups(n)
        .map((x) => x.toString(16).padStart(4, "0"))
        .join(":"),
      compressed: compress(n),
      type,
      prefix: p,
      network: `${compress(net)}/${p}`,
      subnets64: p <= 64 ? (2n ** BigInt(64 - p)).toString() : "prefix longer than /64",
      hostBits: 128 - p,
    };
    if (i.mac) {
      const m = String(i.mac).replace(/[:-]/g, "");
      need(/^[0-9a-fA-F]{12}$/.test(m), "MAC must be 6 bytes hex");
      const b = [...Buffer.from(m, "hex")];
      b[0] ^= 2;
      const id = [b[0], b[1], b[2], 0xff, 0xfe, b[3], b[4], b[5]];
      out.eui64InterfaceId = [0, 2, 4, 6]
        .map((k) => ((id[k] << 8) | id[k + 1]).toString(16))
        .join(":");
    }
    return out;
  },
});
