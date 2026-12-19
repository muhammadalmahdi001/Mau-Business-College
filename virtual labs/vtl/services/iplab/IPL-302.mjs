import { svc, f } from "../../core/define.mjs";
import { need, round, rng, mean } from "../../core/util.mjs";
import { nelderMead } from "../../core/lib/optim.mjs";
const NOISE_FLOOR = -95,
  chOf = (fq) =>
    fq >= 2412 && fq <= 2472
      ? (fq - 2407) / 5
      : fq === 2484
        ? 14
        : fq >= 5000
          ? (fq - 5000) / 5
          : null;
// Parse survey text. csv: x,y,bssid,ssid,rssi[,channel]   iw: "# point X Y" then blocks of `iw dev wlan0 scan` output.
export function parseSurvey(text, format) {
  const out = [],
    bad = [];
  if (format === "csv") {
    for (const [n, line] of text.split(/\r?\n/).entries()) {
      const t = line.trim();
      if (!t || /^x\s*,/i.test(t) || t.startsWith("#")) continue;
      const c = t.split(",").map((s) => s.trim()),
        x = +c[0],
        y = +c[1],
        rssi = +c[4];
      if (
        c.length < 5 ||
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !/^[0-9a-f:]{11,17}$/i.test(c[2]) ||
        !Number.isFinite(rssi) ||
        rssi > 0 ||
        rssi < -120
      ) {
        bad.push(`line ${n + 1}: ${t.slice(0, 50)}`);
        continue;
      }
      out.push({ x, y, bssid: c[2].toLowerCase(), ssid: c[3], rssi, channel: c[5] ? +c[5] : null });
    }
    return { rows: out, rejected: bad };
  }
  need(format === "iw", "format must be csv or iw");
  let pt = null,
    cur = null;
  const push = () => {
    if (cur && pt) {
      if (cur.rssi != null)
        out.push({
          x: pt[0],
          y: pt[1],
          bssid: cur.bssid,
          ssid: cur.ssid || "",
          rssi: cur.rssi,
          channel: cur.channel,
        });
      else bad.push(`BSS ${cur.bssid} has no signal line`);
    }
    cur = null;
  };
  for (const line of text.split(/\r?\n/)) {
    let m;
    if ((m = /^#\s*point\s+(-?[\d.]+)\s+(-?[\d.]+)/i.exec(line))) {
      push();
      pt = [+m[1], +m[2]];
    } else if ((m = /^BSS\s+([0-9a-f:]{17})/i.exec(line))) {
      push();
      cur = { bssid: m[1].toLowerCase(), rssi: null, channel: null };
    } else if (cur && (m = /^\s*freq:\s*(\d+)/.exec(line))) cur.channel = chOf(+m[1]);
    else if (cur && (m = /^\s*signal:\s*(-?[\d.]+)\s*dBm/.exec(line))) cur.rssi = +m[1];
    else if (cur && (m = /^\s*SSID:\s*(.*)$/.exec(line))) cur.ssid = m[1].trim();
    else if (cur && (m = /DS Parameter set: channel (\d+)/.exec(line))) cur.channel = +m[1];
  }
  push();
  return { rows: out, rejected: bad };
}
const rssiAt = (ap, x, y) =>
  ap.A - 10 * ap.n * Math.log10(Math.max(Math.hypot(x - ap.x, y - ap.y), 1));
function demoSurvey(seed) {
  const r = rng(`wifi:${seed}`),
    aps = [
      { bssid: "aa:bb:cc:00:00:01", ssid: "VTL-Lab", x: 12, y: 7, A: -38, n: 2.8, channel: 1 },
      { bssid: "aa:bb:cc:00:00:02", ssid: "VTL-Lab", x: 36, y: 21, A: -40, n: 3.2, channel: 3 },
    ],
    rows = [];
  for (let x = 2; x <= 48; x += 5)
    for (let y = 2; y <= 28; y += 5)
      for (const a of aps) {
        const v = rssiAt(a, x, y) + r.norm() * 1.5;
        if (v > -92)
          rows.push({ x, y, bssid: a.bssid, ssid: a.ssid, rssi: round(v, 1), channel: a.channel });
      }
  return {
    rows: rows.map((q) => `${q.x},${q.y},${q.bssid},${q.ssid},${q.rssi},${q.channel}`).join("\n"),
    truth: aps,
  };
}
const DEMO = demoSurvey(5);
export default svc({
  id: "IPL-302",
  lab: "IPLAB",
  title:
    "Wireless site survey: path-loss fitting, AP location, coverage, dead zones and interference from measured RSSI",
  summary:
    'Turns RSSI readings taken at known positions (CSV, or pasted `iw dev wlan0 scan` output labelled with "# point x y") into an engineering survey: per access point it fits the log-distance path-loss model RSSI = A - 10·n·log10(d) and estimates the AP position by Nelder-Mead least squares, reports fit quality, then maps coverage (excellent/good/fair/poor/dead), dead-zone area, SNR and co-channel / adjacent-channel SINR over the floor, flags overlapping 2.4 GHz channels and recommends where extra APs would remove the most dead area.',
  untested:
    "no survey instrument or physical site was available: the maths is verified on synthetic RSSI generated from a known model (AP position and exponent recovered) and the parsers on sample `iw` and CSV text, not on readings from real hardware.",
  fields: [
    f("format", "text", "csv", "csv | iw", ["csv", "iw"]),
    f("data", "area", DEMO.rows, "measurements"),
    f("floorW", "number", 50, "floor width (m)"),
    f("floorH", "number", 30, "floor depth (m)"),
    f("minRssi", "number", -75, "coverage threshold (dBm)"),
    f("extraAps", "number", 1, "APs to recommend"),
    f("cell", "number", 1, "map cell size (m)"),
  ],
  run(i) {
    need(
      i.floorW >= 5 &&
        i.floorW <= 500 &&
        i.floorH >= 5 &&
        i.floorH <= 500 &&
        i.cell >= 0.5 &&
        i.cell <= 10 &&
        (i.floorW / i.cell) * (i.floorH / i.cell) <= 40000 &&
        i.minRssi >= -95 &&
        i.minRssi <= -40 &&
        i.extraAps >= 0 &&
        i.extraAps <= 5,
      "floor 5-500 m, cell 0.5-10 m (max 40,000 cells), minRssi -95..-40, extraAps 0-5",
    );
    const { rows, rejected } = parseSurvey(i.data, i.format);
    need(
      rows.length >= 6,
      `need at least 6 valid measurements (got ${rows.length}${rejected.length ? "; first rejected: " + rejected[0] : ""})`,
    );
    const by = {};
    for (const m of rows) (by[m.bssid] ||= []).push(m);
    const aps = [],
      skipped = [];
    for (const [bssid, pts] of Object.entries(by)) {
      const use = pts.filter((p) => p.rssi > -92);
      if (use.length < 5) {
        skipped.push({ bssid, reason: `only ${use.length} usable readings (need 5)` });
        continue;
      }
      const sx = use.reduce((s, p) => s + p.x, 0),
        w = use.map((p) => 10 ** (p.rssi / 10)),
        W = w.reduce((a, b) => a + b, 0),
        cx = use.reduce((s, p, k) => s + p.x * w[k], 0) / W,
        cy = use.reduce((s, p, k) => s + p.y * w[k], 0) / W;
      const sse = ([x, y, A, n]) =>
        use.reduce(
          (s, p) =>
            s +
            (p.rssi - (A - 10 * n * Math.log10(Math.max(Math.hypot(p.x - x, p.y - y), 1)))) ** 2,
          0,
        );
      let best = null;
      for (const [dx, dy] of [
        [0, 0],
        [4, 0],
        [-4, 0],
        [0, 4],
        [0, -4],
      ]) {
        const r = nelderMead(sse, [cx + dx, cy + dy, -40, 3], {
          step: [3, 3, 5, 0.5],
          iters: 500,
          lo: [-50, -50, -80, 1.2],
          hi: [i.floorW + 50, i.floorH + 50, -10, 6],
        });
        if (!best || r.f < best.f) best = r;
      }
      const [x, y, A, n] = best.x,
        mu = mean(use.map((p) => p.rssi)),
        sst = use.reduce((s, p) => s + (p.rssi - mu) ** 2, 0),
        ch = use.find((p) => p.channel)?.channel ?? null;
      aps.push({
        bssid,
        ssid: use[0].ssid,
        channel: ch,
        x: round(x, 2),
        y: round(y, 2),
        A: round(A, 1),
        n: round(n, 2),
        readings: use.length,
        rmseDb: round(Math.sqrt(best.f / use.length), 2),
        r2: round(1 - best.f / sst, 3),
        strongestReading: Math.max(...use.map((p) => p.rssi)),
        confidence:
          use.length >= 12 && 1 - best.f / sst > 0.9
            ? "good"
            : use.length >= 8
              ? "fair"
              : "low: take more readings spread around the AP",
      });
    }
    need(aps.length, "no access point had enough readings to fit");
    const nx = Math.round(i.floorW / i.cell),
      ny = Math.round(i.floorH / i.cell),
      cells = [],
      cls = (v) =>
        v >= -55 ? "excellent" : v >= -67 ? "good" : v >= -75 ? "fair" : v >= -82 ? "poor" : "dead",
      counts = { excellent: 0, good: 0, fair: 0, poor: 0, dead: 0 };
    const overlap = (a, b) =>
      a == null || b == null
        ? 0
        : a === b
          ? 1
          : a <= 14 && b <= 14 && Math.abs(a - b) < 5
            ? 0.35
            : 0;
    let below = 0,
      sinrSum = 0,
      sinrN = 0;
    for (let a = 0; a < ny; a++)
      for (let b = 0; b < nx; b++) {
        const x = (b + 0.5) * i.cell,
          y = (a + 0.5) * i.cell,
          rs = aps.map((p) => rssiAt(p, x, y)),
          k = rs.indexOf(Math.max(...rs)),
          S = rs[k];
        let I = 10 ** (NOISE_FLOOR / 10);
        aps.forEach((p, q) => {
          if (q !== k) I += overlap(aps[k].channel, p.channel) * 10 ** (rs[q] / 10);
        });
        const sinr = S - 10 * Math.log10(I);
        counts[cls(S)]++;
        if (S < i.minRssi) below++;
        if (S >= i.minRssi) {
          sinrSum += sinr;
          sinrN++;
        }
        cells.push({ x, y, S, k, sinr });
      }
    const total = nx * ny,
      pct = (v) => round((v / total) * 100, 1),
      channelIssues = [];
    for (let p = 0; p < aps.length; p++)
      for (let q = p + 1; q < aps.length; q++) {
        const o = overlap(aps[p].channel, aps[q].channel);
        if (o === 1)
          channelIssues.push(
            `${aps[p].bssid} and ${aps[q].bssid} share channel ${aps[p].channel} (co-channel interference)`,
          );
        else if (o > 0)
          channelIssues.push(
            `channels ${aps[p].channel} and ${aps[q].channel} overlap: use 1, 6 and 11 on 2.4 GHz`,
          );
      }
    const rec = [],
      extra = [];
    let covered = cells.map((c) => c.S >= i.minRssi);
    for (let e = 0; e < i.extraAps; e++) {
      let bestC = null;
      for (let y = 1; y < i.floorH; y += 2)
        for (let x = 1; x < i.floorW; x += 2) {
          const ap = { x, y, A: -40, n: 3 };
          let gain = 0;
          for (let q = 0; q < cells.length; q++)
            if (!covered[q] && rssiAt(ap, cells[q].x, cells[q].y) >= i.minRssi) gain++;
          if (!bestC || gain > bestC.gain) bestC = { x, y, gain };
        }
      if (!bestC || bestC.gain === 0) break;
      const ap = { x: bestC.x, y: bestC.y, A: -40, n: 3 };
      cells.forEach((c, q) => {
        if (rssiAt(ap, c.x, c.y) >= i.minRssi) covered[q] = true;
      });
      rec.push({
        x: bestC.x,
        y: bestC.y,
        newlyCoveredAreaM2: round(bestC.gain * i.cell * i.cell, 1),
        assumes: "typical AP: 1 m RSSI -40 dBm, exponent 3.0",
      });
    }
    const resid = rows
      .filter((m) => aps.some((p) => p.bssid === m.bssid))
      .map((m) =>
        Math.abs(
          m.rssi -
            rssiAt(
              aps.find((p) => p.bssid === m.bssid),
              m.x,
              m.y,
            ),
        ),
      );
    const S = 600,
      sx = S / i.floorW,
      sy = (S * i.floorH) / i.floorW / i.floorH,
      col = {
        excellent: "#1a9850",
        good: "#91cf60",
        fair: "#fee08b",
        poor: "#fc8d59",
        dead: "#d73027",
      };
    let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${round(i.floorH * sx, 0)}" role="img" aria-label="coverage map">`;
    for (const c of cells)
      svg += `<rect x="${round((c.x - i.cell / 2) * sx, 1)}" y="${round((c.y - i.cell / 2) * sx, 1)}" width="${round(i.cell * sx + 0.4, 1)}" height="${round(i.cell * sx + 0.4, 1)}" fill="${col[cls(c.S)]}"/>`;
    for (const m of rows)
      svg += `<circle cx="${round(m.x * sx, 1)}" cy="${round(m.y * sx, 1)}" r="1.6" fill="#222" fill-opacity="0.5"/>`;
    for (const p of aps)
      svg += `<path d="M${round(p.x * sx, 1)} ${round(p.y * sx - 8, 1)} l7 14 h-14z" fill="#111" stroke="#fff"/>`;
    for (const p of rec)
      svg += `<circle cx="${round(p.x * sx, 1)}" cy="${round(p.y * sx, 1)}" r="8" fill="none" stroke="#0057ff" stroke-width="3" stroke-dasharray="4 3"/>`;
    svg += "</svg>";
    return {
      readings: rows.length,
      rejectedLines: rejected.length,
      skippedAps: skipped,
      accessPoints: aps,
      coverage: {
        cells: total,
        cellM2: i.cell * i.cell,
        thresholdDbm: i.minRssi,
        classPct: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, pct(v)])),
        belowThresholdPct: pct(below),
        deadZoneAreaM2: round(counts.dead * i.cell * i.cell, 1),
        meanSinrDbWhereCovered: sinrN ? round(sinrSum / sinrN, 1) : null,
      },
      modelMeanAbsErrorDb: round(mean(resid), 2),
      channelIssues,
      recommendedExtraAps: rec,
      coverageAfterRecommendationPct: round((covered.filter(Boolean).length / total) * 100, 1),
      svg,
      note: "Indoor propagation is not a single exponent: walls, people and furniture add shadowing. Treat the model as a planning aid and confirm with more readings near the recommended positions.",
    };
  },
});
