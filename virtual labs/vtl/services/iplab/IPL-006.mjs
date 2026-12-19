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
const MAC = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i;
export default svc({
  id: "IPL-006",
  lab: "IPLAB",
  title: "Switch MAC-address-table simulator",
  summary:
    "Plays frames through a learning switch: learns source MACs, forwards, floods unknown/broadcast, filters same-port traffic and flags MAC moves.",
  fields: [
    f("ports", "number", 4),
    f("frames", "json", [
      { inPort: 1, src: "aa:aa:aa:aa:aa:01", dst: "aa:aa:aa:aa:aa:02" },
      { inPort: 2, src: "aa:aa:aa:aa:aa:02", dst: "aa:aa:aa:aa:aa:01" },
      { inPort: 1, src: "aa:aa:aa:aa:aa:01", dst: "ff:ff:ff:ff:ff:ff" },
      { inPort: 3, src: "aa:aa:aa:aa:aa:01", dst: "aa:aa:aa:aa:aa:02" },
    ]),
  ],
  run(i) {
    const n = Math.trunc(i.ports);
    need(n >= 2 && n <= 48, "ports must be 2-48");
    const table = {},
      steps = [];
    i.frames.forEach((fr, k) => {
      need(MAC.test(fr.src) && MAC.test(fr.dst), `Frame ${k + 1}: invalid MAC`);
      need(fr.inPort >= 1 && fr.inPort <= n, `Frame ${k + 1}: inPort out of range`);
      const src = fr.src.toLowerCase(),
        dst = fr.dst.toLowerCase(),
        notes = [];
      need(
        parseInt(src.slice(0, 2), 16) % 2 === 0,
        `Frame ${k + 1}: multicast/broadcast source MAC is invalid`,
      );
      if (table[src] && table[src] !== fr.inPort)
        notes.push(
          `MAC MOVE: ${src} moved from port ${table[src]} to ${fr.inPort} (possible loop or host relocation)`,
        );
      if (!table[src]) notes.push("learned");
      table[src] = fr.inPort;
      let action, out;
      if (dst === "ff:ff:ff:ff:ff:ff" || parseInt(dst.slice(0, 2), 16) % 2 === 1) {
        action = "flood (broadcast/multicast)";
        out = [...Array(n).keys()].map((x) => x + 1).filter((x) => x !== fr.inPort);
      } else if (!table[dst]) {
        action = "flood (unknown unicast)";
        out = [...Array(n).keys()].map((x) => x + 1).filter((x) => x !== fr.inPort);
      } else if (table[dst] === fr.inPort) {
        action = "filter (destination on same port)";
        out = [];
      } else {
        action = "forward";
        out = [table[dst]];
      }
      steps.push({
        frame: k + 1,
        inPort: fr.inPort,
        src,
        dst,
        action,
        outPorts: out,
        notes,
        table: { ...table },
      });
    });
    return {
      steps,
      finalTable: Object.entries(table).map(([mac, port]) => ({ mac, port })),
      floods: steps.filter((s) => s.action.startsWith("flood")).length,
    };
  },
});
