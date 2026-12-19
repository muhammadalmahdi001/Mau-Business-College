import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
export default svc({
  id: "GDL-106",
  lab: "GDLAB",
  title: "Bezier path analysis: length, bounding box, extrema & node-count optimiser",
  summary:
    "Evaluates cubic Bezier segments: arc length by adaptive subdivision, tight bounding box via derivative roots, curvature extremes, a polyline approximation and the number of nodes needed for a flatness tolerance, with SVG.",
  fields: [
    f("p0", "json", [20, 120]),
    f("p1", "json", [60, 10]),
    f("p2", "json", [160, 10]),
    f("p3", "json", [200, 120]),
    f("tolerance", "number", 0.5),
  ],
  run(i) {
    const P = [i.p0, i.p1, i.p2, i.p3];
    need(
      P.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)),
      "points must be [x,y]",
    );
    const at = (t) =>
        [0, 1].map(
          (k) =>
            (1 - t) ** 3 * P[0][k] +
            3 * (1 - t) ** 2 * t * P[1][k] +
            3 * (1 - t) * t * t * P[2][k] +
            t ** 3 * P[3][k],
        ),
      d1 = (t) =>
        [0, 1].map(
          (k) =>
            3 * (1 - t) ** 2 * (P[1][k] - P[0][k]) +
            6 * (1 - t) * t * (P[2][k] - P[1][k]) +
            3 * t * t * (P[3][k] - P[2][k]),
        ),
      d2 = (t) =>
        [0, 1].map(
          (k) =>
            6 * (1 - t) * (P[2][k] - 2 * P[1][k] + P[0][k]) +
            6 * t * (P[3][k] - 2 * P[2][k] + P[1][k]),
        ),
      dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const len = (t0, t1, d = 0) => {
      const m = (t0 + t1) / 2,
        a = at(t0),
        b = at(m),
        c = at(t1),
        chord = dist(a, c),
        arc = dist(a, b) + dist(b, c);
      return arc - chord < 1e-4 || d > 14 ? arc : len(t0, m, d + 1) + len(m, t1, d + 1);
    };
    const roots = [0, 1];
    for (let k = 0; k < 2; k++) {
      const a = -P[0][k] + 3 * P[1][k] - 3 * P[2][k] + P[3][k],
        b = 2 * (P[0][k] - 2 * P[1][k] + P[2][k]),
        c = P[1][k] - P[0][k],
        A = a,
        B = b,
        C = c;
      if (Math.abs(A) < 1e-12) {
        if (Math.abs(B) > 1e-12) roots.push(-C / B);
      } else {
        const disc = B * B - 4 * A * C;
        if (disc >= 0)
          roots.push((-B + Math.sqrt(disc)) / (2 * A), (-B - Math.sqrt(disc)) / (2 * A));
      }
    }
    const pts = roots.filter((t) => t >= 0 && t <= 1).map(at),
      xs = pts.map((p) => p[0]),
      ys = pts.map((p) => p[1]);
    let kmax = 0,
      tk = 0;
    for (let k = 0; k <= 200; k++) {
      const t = k / 200,
        a = d1(t),
        b = d2(t),
        cu = Math.abs(a[0] * b[1] - a[1] * b[0]) / Math.max(1e-12, Math.hypot(...a) ** 3);
      if (cu > kmax) {
        kmax = cu;
        tk = t;
      }
    }
    let n = 1;
    for (; n < 512; n *= 2) {
      let worst = 0;
      for (let s = 0; s < n; s++) {
        const t0 = s / n,
          t1 = (s + 1) / n,
          a = at(t0),
          c = at(t1),
          m = at((t0 + t1) / 2),
          mid = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
        worst = Math.max(worst, dist(m, mid));
      }
      if (worst <= i.tolerance) break;
    }
    const poly = Array.from({ length: n + 1 }, (_, s) => at(s / n)),
      svg = `<svg viewBox="0 0 240 150" xmlns="http://www.w3.org/2000/svg"><path d="M${P[0]} C${P[1]} ${P[2]} ${P[3]}" fill="none" stroke="#1e6fb8" stroke-width="2"/><polyline points="${poly.map((p) => p.join(",")).join(" ")}" fill="none" stroke="#e53935" stroke-dasharray="3 2"/><polyline points="${P.map((p) => p.join(",")).join(" ")}" fill="none" stroke="currentColor" opacity=".3"/></svg>`;
    return {
      arcLength: round(len(0, 1), 3),
      boundingBox: {
        x: [round(Math.min(...xs), 2), round(Math.max(...xs), 2)],
        y: [round(Math.min(...ys), 2), round(Math.max(...ys), 2)],
      },
      controlHullBox: {
        x: [Math.min(...P.map((p) => p[0])), Math.max(...P.map((p) => p[0]))],
        y: [Math.min(...P.map((p) => p[1])), Math.max(...P.map((p) => p[1]))],
      },
      maxCurvature: {
        value: round(kmax, 5),
        atT: tk,
        minRadius: round(1 / kmax, 2),
        point: at(tk).map((x) => round(x, 2)),
      },
      segmentsForTolerance: n,
      polylineLength: round(
        poly.slice(1).reduce((s, p, k) => s + dist(p, poly[k]), 0),
        3,
      ),
      svg,
      note: "The tight bounding box is smaller than the control-point hull: tools that use the hull over-estimate the artwork size.",
    };
  },
});
