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
  id: "IPL-018",
  lab: "IPLAB",
  title: "Wireless coverage & channel planner",
  summary:
    "Estimates RSSI (log-distance model) per client, picks best AP, flags weak coverage and co-channel/adjacent-channel interference.",
  fields: [
    f("band", "text", "2.4", "2.4 | 5"),
    f("wallLossDb", "number", 6),
    f("aps", "json", [
      { name: "AP1", x: 0, y: 0, ch: 1, tx: 17 },
      { name: "AP2", x: 20, y: 0, ch: 3, tx: 17 },
      { name: "AP3", x: 40, y: 0, ch: 11, tx: 17 },
    ]),
    f("clients", "json", [
      { name: "Laptop A", x: 8, y: 3, walls: 1 },
      { name: "Laptop B", x: 30, y: 5, walls: 0 },
      { name: "Phone C", x: 70, y: 0, walls: 2 },
    ]),
  ],
  run(i) {
    const f0 = i.band === "5" ? 5500 : 2437,
      n = i.band === "5" ? 3.3 : 3.0,
      fspl1 = 20 * Math.log10(f0) + 20 * Math.log10(0.001) + 32.44,
      d = (a, b) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    const rssi = (ap, c) =>
      round(ap.tx - (fspl1 + 10 * n * Math.log10(d(ap, c)) + (c.walls || 0) * i.wallLossDb), 1);
    const clients = i.clients.map((c) => {
      const all = i.aps
        .map((ap) => ({ ap: ap.name, rssi: rssi(ap, c) }))
        .sort((a, b) => b.rssi - a.rssi);
      const q = all[0].rssi;
      return {
        client: c.name,
        best: all[0],
        quality:
          q >= -60
            ? "good"
            : q >= -70
              ? "fair (VoIP risk)"
              : q >= -80
                ? "weak"
                : "no usable signal",
        all,
      };
    });
    const overlapMin = i.band === "5" ? 0 : 4,
      interference = [];
    for (let a = 0; a < i.aps.length; a++)
      for (let b = a + 1; b < i.aps.length; b++) {
        const A = i.aps[a],
          B = i.aps[b],
          diff = Math.abs(A.ch - B.ch);
        if (diff <= overlapMin && d(A, B) < 60)
          interference.push({
            aps: [A.name, B.name],
            type: diff === 0 ? "co-channel (shares airtime)" : "adjacent-channel (harmful overlap)",
            distanceM: round(d(A, B), 1),
            fix: i.band === "5" ? "use non-overlapping 5 GHz channels" : "use channels 1, 6, 11",
          });
      }
    return {
      band: i.band + " GHz",
      clients,
      interference,
      planOk: interference.length === 0 && clients.every((c) => c.best.rssi >= -70),
    };
  },
});
