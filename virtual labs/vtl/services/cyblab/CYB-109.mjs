import { svc, f } from "../../core/define.mjs";
import { need, rng, round } from "../../core/util.mjs";
import { mean, sd } from "../../core/stats.mjs";
// Network-flow anomaly detection: port scans, host sweeps, C2 beaconing (regular intervals) and exfiltration (volume outliers).
export default svc({
  id: "CYB-109",
  lab: "CYBLAB",
  title: "Flow-log threat hunting: scans, sweeps, beaconing & exfiltration",
  summary:
    "Analyses connection records (supplied or seeded synthetic with hidden implants) using distinct-port/host counts per window, interval regularity (coefficient of variation) and per-source byte outliers, and lists the detections with evidence and the attacker timeline.",
  fields: [
    f("flows", "json", []),
    f("seed", "text", "hunt-1"),
    f("scanPortThreshold", "number", 25),
    f("sweepHostThreshold", "number", 15),
    f("beaconMinConnections", "number", 8),
    f("beaconMaxCv", "number", 0.15),
    f("exfilZ", "number", 3),
  ],
  run(i) {
    let F = i.flows;
    const synthetic = !Array.isArray(F) || !F.length;
    if (synthetic) {
      const r = rng(i.seed),
        H = Array.from({ length: 30 }, (_, k) => `10.0.0.${k + 10}`),
        S = ["10.0.9.1", "10.0.9.2", "10.0.9.3"];
      F = [];
      for (let k = 0; k < 600; k++)
        F.push({
          t: r.int(0, 3600),
          src: r.pick(H),
          dst: r.pick(S),
          dport: r.pick([53, 80, 443, 445]),
          bytes: r.int(500, 40000),
        });
      for (let p = 1; p <= 120; p++)
        F.push({ t: 1200 + p, src: "10.0.0.66", dst: "10.0.9.2", dport: p * 7, bytes: 60 });
      for (let h = 1; h <= 40; h++)
        F.push({ t: 2000 + h, src: "10.0.0.77", dst: `10.0.${h}.1`, dport: 445, bytes: 80 });
      for (let b = 0; b < 40; b++)
        F.push({
          t: 60 * b + r.int(0, 1),
          src: "10.0.0.23",
          dst: "203.0.113.9",
          dport: 443,
          bytes: 300,
        });
      for (let b = 0; b < 6; b++)
        F.push({
          t: 3000 + b * 30,
          src: "10.0.0.31",
          dst: "198.51.100.7",
          dport: 443,
          bytes: 160000000,
        });
    }
    need(
      F.length <= 100000 && F.every((x) => x.src && x.dst && Number.isFinite(x.t)),
      "flows need t, src, dst (<=100000)",
    );
    const by = {};
    F.forEach((x) => (by[x.src] ||= []).push(x));
    const det = [];
    for (const [src, fl] of Object.entries(by)) {
      const ports = new Set(fl.map((x) => `${x.dst}:${x.dport}`)),
        perDst = {};
      fl.forEach((x) => (perDst[x.dst] ||= new Set()).add(x.dport));
      const maxPorts = Math.max(...Object.values(perDst).map((s) => s.size)),
        hosts = new Set(fl.map((x) => x.dst)).size;
      if (maxPorts >= i.scanPortThreshold)
        det.push({
          type: "PORT SCAN",
          source: src,
          evidence: `${maxPorts} distinct ports on one host`,
          firstSeen: Math.min(...fl.map((x) => x.t)),
          severity: "MEDIUM",
        });
      if (hosts >= i.sweepHostThreshold && maxPorts < i.scanPortThreshold)
        det.push({
          type: "HOST SWEEP",
          source: src,
          evidence: `${hosts} distinct destinations`,
          firstSeen: Math.min(...fl.map((x) => x.t)),
          severity: "MEDIUM",
        });
      const pairs = {};
      fl.forEach((x) => (pairs[`${x.dst}:${x.dport}`] ||= []).push(x.t));
      for (const [k, ts] of Object.entries(pairs)) {
        if (ts.length < i.beaconMinConnections) continue;
        ts.sort((a, b) => a - b);
        const iv = ts.slice(1).map((x, n) => x - ts[n]);
        if (!iv.length || mean(iv) < 5) continue;
        const cv = sd(iv) / mean(iv);
        if (cv <= i.beaconMaxCv)
          det.push({
            type: "BEACONING",
            source: src,
            evidence: `${ts.length} connections to ${k} every ~${round(mean(iv), 0)}s (CV ${round(cv, 3)})`,
            firstSeen: ts[0],
            severity: "HIGH",
          });
      }
    }
    const tot = Object.entries(by).map(([s, fl]) => [
        s,
        fl.reduce((a, x) => a + (x.bytes || 0), 0),
      ]),
      m = mean(tot.map((x) => x[1])),
      s = sd(tot.map((x) => x[1])) || 1;
    for (const [src, b] of tot)
      if ((b - m) / s >= i.exfilZ && b > 5e7)
        det.push({
          type: "POSSIBLE EXFILTRATION",
          source: src,
          evidence: `${round(b / 1e6, 1)} MB sent (z=${round((b - m) / s, 1)})`,
          firstSeen: Math.min(...by[src].map((x) => x.t)),
          severity: "HIGH",
        });
    return {
      flowsAnalysed: F.length,
      sources: Object.keys(by).length,
      dataset: synthetic
        ? "synthetic with implanted scanner, sweeper, beacon and exfil host"
        : "supplied",
      detections: det.sort((a, b) => a.firstSeen - b.firstSeen),
      timeline: det.map((d) => `t+${d.firstSeen}s ${d.source}: ${d.type}`),
      responseSteps: [
        "Confirm with asset owner (could be a vulnerability scanner)",
        "Isolate the host (VLAN quarantine), preserve memory/logs",
        "Block destination IPs at the firewall, hunt for the same indicators elsewhere",
      ],
      limits: "Thresholds trade false positives for misses: tune against your own baseline.",
    };
  },
});
