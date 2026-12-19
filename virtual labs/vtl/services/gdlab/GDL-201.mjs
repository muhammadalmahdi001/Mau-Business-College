import { svc, f } from "../../core/define.mjs";
import { need, round } from "../../core/util.mjs";
const parsePath = (d, seg) => {
  const t = String(d).match(/[MmLlHhVvCcQqZz]|-?\d*\.?\d+(?:e-?\d+)?/g) || [];
  need(t.length, "empty path");
  let k = 0,
    cmd = "",
    x = 0,
    y = 0,
    sx = 0,
    sy = 0;
  const polys = [];
  let cur = null;
  const num = () => {
    need(k < t.length && !/^[A-Za-z]$/.test(t[k]), `path data ended early near command ${cmd}`);
    return +t[k++];
  };
  const flat = (p0, p1, p2, p3) => {
    const out = [];
    for (let s = 1; s <= seg; s++) {
      const u = s / seg,
        v = 1 - u;
      out.push(
        p3
          ? [
              v ** 3 * p0[0] + 3 * v * v * u * p1[0] + 3 * v * u * u * p2[0] + u ** 3 * p3[0],
              v ** 3 * p0[1] + 3 * v * v * u * p1[1] + 3 * v * u * u * p2[1] + u ** 3 * p3[1],
            ]
          : [
              v * v * p0[0] + 2 * v * u * p1[0] + u * u * p2[0],
              v * v * p0[1] + 2 * v * u * p1[1] + u * u * p2[1],
            ],
      );
    }
    return out;
  };
  while (k < t.length) {
    if (/^[A-Za-z]$/.test(t[k])) cmd = t[k++];
    else need(cmd && !/[Zz]/.test(cmd), "unexpected number");
    const rel = cmd === cmd.toLowerCase(),
      C = cmd.toUpperCase();
    if (C === "M") {
      let a = num(),
        b = num();
      if (rel) {
        a += x;
        b += y;
      }
      x = sx = a;
      y = sy = b;
      cur = [[x, y]];
      polys.push(cur);
      cmd = rel ? "l" : "L";
    } else {
      need(cur, "path must start with M");
      if (C === "L") {
        let a = num(),
          b = num();
        if (rel) {
          a += x;
          b += y;
        }
        x = a;
        y = b;
        cur.push([x, y]);
      } else if (C === "H") {
        let a = num();
        x = rel ? x + a : a;
        cur.push([x, y]);
      } else if (C === "V") {
        let a = num();
        y = rel ? y + a : a;
        cur.push([x, y]);
      } else if (C === "Q") {
        const p = [
          [num(), num()],
          [num(), num()],
        ].map(([a, b]) => (rel ? [a + x, b + y] : [a, b]));
        cur.push(...flat([x, y], p[0], p[1]));
        [x, y] = p[1];
      } else if (C === "C") {
        const p = [
          [num(), num()],
          [num(), num()],
          [num(), num()],
        ].map(([a, b]) => (rel ? [a + x, b + y] : [a, b]));
        cur.push(...flat([x, y], p[0], p[1], p[2]));
        [x, y] = p[2];
      } else if (C === "Z") {
        x = sx;
        y = sy;
        cur = null;
      }
    }
  }
  return polys;
};
export default svc({
  id: "GDL-201",
  lab: "GDLAB",
  title:
    "SVG path geometry: flatten curves, polygon area, perimeter, centroid & bounding box (shoelace)",
  summary:
    "Parses an SVG path (M, L, H, V, C, Q, Z in absolute or relative form), flattens Bezier curves into line segments, and computes the exact polygon area by the shoelace formula, perimeter, centroid, bounding box and orientation, so print and cut designs can be costed (material area, cutting length) without a design tool.",
  fields: [
    f("pathData", "text", "M 10 10 H 110 V 60 Q 110 110 60 110 L 10 110 Z"),
    f("curveSegments", "number", 24),
    f("unitsPerMm", "number", 1),
    f("materialCostPerM2", "number", 1800),
    f("cutCostPerM", "number", 120),
  ],
  run(i) {
    need(
      i.curveSegments >= 4 && i.curveSegments <= 200 && i.unitsPerMm > 0,
      "segments 4-200, unitsPerMm > 0",
    );
    const P = parsePath(i.pathData, i.curveSegments).filter((p) => p.length >= 3);
    need(P.length >= 1, "path needs at least one closed or open shape with 3+ points");
    const shapes = P.map((p) => {
        let a = 0,
          cx = 0,
          cy = 0,
          per = 0;
        for (let k = 0; k < p.length; k++) {
          const [x1, y1] = p[k],
            [x2, y2] = p[(k + 1) % p.length],
            c = x1 * y2 - x2 * y1;
          a += c;
          cx += (x1 + x2) * c;
          cy += (y1 + y2) * c;
          per += Math.hypot(x2 - x1, y2 - y1);
        }
        a /= 2;
        return {
          area: Math.abs(a),
          signed: a,
          cx: cx / (6 * a),
          cy: cy / (6 * a),
          perimeter: per,
          points: p.length,
          xs: p.map((q) => q[0]),
          ys: p.map((q) => q[1]),
        };
      }),
      A = shapes.reduce((s, x) => s + x.area, 0),
      per = shapes.reduce((s, x) => s + x.perimeter, 0),
      mm2 = A / i.unitsPerMm ** 2,
      mm = per / i.unitsPerMm,
      xs = shapes.flatMap((s) => s.xs),
      ys = shapes.flatMap((s) => s.ys);
    return {
      shapes: shapes.length,
      pointsAfterFlattening: shapes.reduce((s, x) => s + x.points, 0),
      areaUnits2: round(A, 3),
      perimeterUnits: round(per, 3),
      centroid:
        shapes.length === 1
          ? { x: round(shapes[0].cx, 3), y: round(shapes[0].cy, 3) }
          : shapes.map((s) => ({ x: round(s.cx, 2), y: round(s.cy, 2) })),
      boundingBox: {
        minX: round(Math.min(...xs), 2),
        minY: round(Math.min(...ys), 2),
        width: round(Math.max(...xs) - Math.min(...xs), 2),
        height: round(Math.max(...ys) - Math.min(...ys), 2),
      },
      orientation:
        shapes[0].signed > 0 ? "clockwise on screen (y down)" : "counter-clockwise on screen",
      areaMm2: round(mm2, 1),
      cutLengthMm: round(mm, 1),
      costing: {
        material: round((mm2 / 1e6) * i.materialCostPerM2, 2),
        cutting: round((mm / 1000) * i.cutCostPerM, 2),
        total: round((mm2 / 1e6) * i.materialCostPerM2 + (mm / 1000) * i.cutCostPerM, 2),
      },
      boundingBoxFillPct: round(
        (A / ((Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys)))) * 100,
        1,
      ),
      svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${Math.min(...xs) - 10} ${Math.min(...ys) - 10} ${Math.max(...xs) - Math.min(...xs) + 20} ${Math.max(...ys) - Math.min(...ys) + 20}" width="100%"><path d="${i.pathData.replace(/"/g, "")}" fill="#cfe8ff" stroke="#17406d" stroke-width="2"/><circle cx="${shapes[0].cx}" cy="${shapes[0].cy}" r="3" fill="#c0392b"/></svg>`,
      note: "Area is of the flattened polygon, so it slightly under-estimates curved shapes; raise curveSegments for accuracy. Self-intersecting paths give a signed area that cancels.",
    };
  },
});
