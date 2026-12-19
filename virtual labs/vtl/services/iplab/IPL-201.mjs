import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { parse6, full6, comp6, cidr6, groups6 } from "../../core/lib/ip6.mjs";
const CLASSES = [
  ["::1/128", "loopback"],
  ["::/128", "unspecified"],
  ["fe80::/10", "link-local unicast"],
  ["fc00::/7", "unique local (ULA)"],
  ["ff00::/8", "multicast"],
  ["2001:db8::/32", "documentation"],
  ["2000::/3", "global unicast"],
];
export default svc({
  id: "IPL-201",
  lab: "IPLAB",
  title: "IPv6 workbench: canonical form, subnet plan, EUI-64, link-local & solicited-node",
  summary:
    "Parses any IPv6 text form, produces the RFC 5952 canonical compression and the full expansion, classifies the address, splits a parent prefix into child subnets (exact BigInt counts), builds the EUI-64 interface ID from a MAC and derives the link-local and solicited-node multicast addresses.",
  fields: [
    f("address", "text", "2001:0db8:0000:0000:0000:ff00:0042:8329"),
    f("parent", "text", "2001:db8:abcd::/48"),
    f("childLen", "number", 52),
    f("list", "number", 8),
    f("mac", "text", "00:25:96:12:34:56"),
  ],
  run(i) {
    const v = parse6(i.address),
      P = cidr6(i.parent);
    need(
      Number.isInteger(i.childLen) &&
        i.childLen > P.len &&
        i.childLen <= 128 &&
        i.childLen - P.len <= 64,
      `childLen must be an integer in ${P.len + 1}..${Math.min(128, P.len + 64)}`,
    );
    need(i.list >= 1 && i.list <= 64, "list 1-64");
    const cls =
      CLASSES.find(([c]) => {
        const x = cidr6(c);
        return (v & (((1n << 128n) - 1n) ^ ((1n << BigInt(128 - x.len)) - 1n))) === x.net;
      })?.[1] || "other / reserved";
    const count = 1n << BigInt(i.childLen - P.len),
      step = 1n << BigInt(128 - i.childLen),
      subs = [];
    for (let k = 0n; k < BigInt(i.list) && k < count; k++) {
      const n = P.net + k * step;
      subs.push({
        index: Number(k),
        network: `${comp6(n)}/${i.childLen}`,
        last: comp6(n + step - 1n),
      });
    }
    const m = String(i.mac).trim().toLowerCase().split(/[:-]/);
    need(m.length === 6 && m.every((x) => /^[0-9a-f]{2}$/.test(x)), "MAC must be 6 hex octets");
    const b = m.map((x) => parseInt(x, 16));
    b[0] ^= 2;
    const iid = [b[0], b[1], b[2], 0xff, 0xfe, b[3], b[4], b[5]].reduce(
      (a, x) => (a << 8n) + BigInt(x),
      0n,
    );
    const ll = (0xfe80n << 112n) | iid,
      sn = (0xff02n << 112n) | (1n << 32n) | (0xffn << 24n) | (v & 0xffffffn);
    return {
      canonical: comp6(v),
      expanded: full6(v),
      classification: cls,
      groups: groups6(v),
      parent: {
        network: `${comp6(P.net)}/${P.len}`,
        last: comp6(P.last),
        totalAddresses: (1n << BigInt(128 - P.len)).toString(),
      },
      childPrefixLen: i.childLen,
      subnetCount: count.toString(),
      addressesPerSubnet: step.toString(),
      subnets: subs,
      eui64: {
        mac: m.join(":"),
        interfaceId: comp6(iid).replace(/^::/, ""),
        universalLocalBitFlipped: true,
        linkLocal: comp6(ll),
      },
      solicitedNodeMulticast: comp6(sn),
      note: "Subnets are normally /64 for hosts (SLAAC needs a /64).",
    };
  },
});
