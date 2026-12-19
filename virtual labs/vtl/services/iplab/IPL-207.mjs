import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import { hex2bytes } from "../../core/lib/crc.mjs";
const cks = (b) => {
  let s = 0;
  for (let k = 0; k < b.length; k += 2) s += (b[k] << 8) + (b[k + 1] ?? 0);
  while (s >> 16) s = (s & 0xffff) + (s >> 16);
  return ~s & 0xffff;
};
export default svc({
  id: "IPL-207",
  lab: "IPLAB",
  title: "IPv4 header checksum & fragmentation: offsets, MF flags and reassembly with loss",
  summary:
    "Computes and verifies the IPv4 header checksum (ones-complement sum), fragments a datagram for a given MTU with correct 8-byte offsets, MF flags and total lengths (or reports Fragmentation Needed when DF is set), then simulates reassembly with dropped fragments.",
  fields: [
    f("headerHex", "text", "45000073000040004011b861c0a80001c0a800c7"),
    f("totalLength", "number", 4000),
    f("mtu", "number", 1500),
    f("df", "number", 0),
    f("lostFragments", "json", []),
  ],
  run(i) {
    const h = hex2bytes(i.headerHex);
    need(h.length === 20, "header must be 20 bytes (no options)");
    const stored = (h[10] << 8) | h[11],
      z = Uint8Array.from(h);
    z[10] = z[11] = 0;
    const calc = cks(z),
      valid = cks(h) === 0;
    need(
      i.mtu >= 68 && i.totalLength >= 21 && i.totalLength <= 65535,
      "MTU >= 68, totalLength 21-65535",
    );
    const ihl = 20,
      data = i.totalLength - ihl;
    let frags = [],
      note = null;
    if (i.totalLength <= i.mtu) note = "fits in the MTU: no fragmentation";
    else if (i.df)
      note = `DF set and ${i.totalLength} > MTU ${i.mtu}: router drops the packet and returns ICMP type 3 code 4 (fragmentation needed, next-hop MTU ${i.mtu}); this is how path-MTU discovery works`;
    else {
      const per = Math.floor((i.mtu - ihl) / 8) * 8;
      for (let off = 0; off < data; off += per) {
        const len = Math.min(per, data - off),
          last = off + len >= data;
        frags.push({
          n: frags.length + 1,
          totalLength: len + ihl,
          dataBytes: len,
          offsetUnits: off / 8,
          byteRange: `${off}-${off + len - 1}`,
          mf: last ? 0 : 1,
        });
      }
    }
    const lost = new Set((i.lostFragments || []).map(Number));
    let reassembled = null;
    if (frags.length) {
      const got = frags.filter((x) => !lost.has(x.n)),
        holes = [];
      let next = 0;
      for (const x of got) {
        if (x.offsetUnits * 8 > next) holes.push(`${next}-${x.offsetUnits * 8 - 1}`);
        next = x.offsetUnits * 8 + x.dataBytes;
      }
      if (next < data) holes.push(`${next}-${data - 1}`);
      reassembled = {
        complete: !holes.length && got.some((x) => !x.mf),
        missingByteRanges: holes,
        outcome: holes.length
          ? "datagram discarded after the reassembly timer: one lost fragment loses the whole datagram (why fragmentation hurts TCP)"
          : "datagram rebuilt",
      };
    }
    return {
      headerChecksumStoredHex: stored.toString(16).padStart(4, "0"),
      headerChecksumComputedHex: calc.toString(16).padStart(4, "0"),
      headerChecksumValid: valid,
      ttl: h[8],
      protocol: h[9],
      source: [...h.slice(12, 16)].join("."),
      destination: [...h.slice(16, 20)].join("."),
      dataBytes: data,
      fragments: frags,
      fragmentCount: frags.length,
      note,
      reassembly: reassembled,
    };
  },
});
