// Plane figures drawn exactly from their measurements: triangles (SSS, SAS, ASA, AAS, RHS, SSA), quadrilaterals, regular
// polygons, circles and sectors, with side and angle labels, equal-side and parallel marks, area and perimeter working.
import * as V from './vec.js';
import { registerPlaced } from './scene.js';
import {
  dimension,
  angleArc,
  rightAngleMark,
  tickMarks,
  parallelMarks,
  label,
  INK,
  DIM_BLUE,
} from './draw.js';

const deg = V.toDeg,
  rad = V.toRad,
  f2 = x => V.fmt(x, 2);
const P = (key, label, def, min = 0.0001, max = 1e6) => ({ key, label, def, min, max });

// ------------------------------------------------------------------ triangle solvers (all return vertices A, B, C with A at the origin and AB on the x axis)
export const TRI_MODES = {
  SSS: {
    name: 'Three sides (SSS)',
    params: [P('a', 'Side a (BC)', 5), P('b', 'Side b (CA)', 4), P('c', 'Side c (AB)', 3)],
  },
  SAS: {
    name: 'Two sides and the angle between them (SAS)',
    params: [
      P('b', 'Side b (CA)', 4),
      P('c', 'Side c (AB)', 5),
      P('A', 'Angle A between them (°)', 60, 0.01, 179.99),
    ],
  },
  ASA: {
    name: 'Two angles and the side between them (ASA)',
    params: [
      P('B', 'Angle B (°)', 50, 0.01, 179.99),
      P('c', 'Side c (AB) between them', 6),
      P('A', 'Angle A (°)', 60, 0.01, 179.99),
    ],
  },
  AAS: {
    name: 'Two angles and a side not between them (AAS)',
    params: [
      P('A', 'Angle A (°)', 50, 0.01, 179.99),
      P('B', 'Angle B (°)', 60, 0.01, 179.99),
      P('a', 'Side a (opposite A)', 5),
    ],
  },
  RHS: {
    name: 'Right angle, hypotenuse and a side (RHS)',
    params: [P('c', 'Hypotenuse (AB)', 5), P('b', 'Side b (CA)', 3)],
  },
  SSA: {
    name: 'Two sides and an angle not between them (SSA)',
    params: [
      P('a', 'Side a (BC)', 4),
      P('b', 'Side b (CA)', 6),
      P('A', 'Angle A (°) opposite side a', 30, 0.01, 179.99),
    ],
  },
};
// Returns { ok, pts:[A,B,C], sides:{a,b,c}, angles:{A,B,C}, solutions, note } or { ok:false, error }.
export function solveTriangle(mode, d, pick = 0) {
  const fail = error => ({ ok: false, error });
  const m = TRI_MODES[mode];
  if (!m) return fail('Unknown way of giving the triangle');
  for (const p of m.params) {
    const v = Number(d[p.key]);
    if (!Number.isFinite(v) || v < p.min || v > p.max)
      return fail(`${p.label} must be between ${p.min} and ${p.max}`);
  }
  const num = k => Number(d[k]);
  let a, b, c, A, B, C;
  const finish = (sides, angles, extra = {}) => {
    const { a, b, c } = sides;
    const x = (b * b + c * c - a * a) / (2 * c);
    const y = Math.sqrt(Math.max(0, b * b - x * x));
    return {
      ok: true,
      pts: [
        [0, 0],
        [c, 0],
        [x, y],
      ],
      sides,
      angles,
      ...extra,
    };
  };
  const byAngles = (a_, b_, c_, A_, B_, C_) => ({
    sides: { a: a_, b: b_, c: c_ },
    angles: { A: A_, B: B_, C: C_ },
  });
  if (mode === 'SSS') {
    a = num('a');
    b = num('b');
    c = num('c');
    if (a + b <= c + 1e-9 || a + c <= b + 1e-9 || b + c <= a + 1e-9)
      return fail(
        'These three sides cannot close into a triangle: the two shorter sides must add up to more than the longest one.',
      );
    A = deg(Math.acos((b * b + c * c - a * a) / (2 * b * c)));
    B = deg(Math.acos((a * a + c * c - b * b) / (2 * a * c)));
    C = 180 - A - B;
  } else if (mode === 'SAS') {
    b = num('b');
    c = num('c');
    A = num('A');
    a = Math.sqrt(b * b + c * c - 2 * b * c * Math.cos(rad(A)));
    B = deg(Math.acos((a * a + c * c - b * b) / (2 * a * c)));
    C = 180 - A - B;
  } else if (mode === 'ASA') {
    A = num('A');
    B = num('B');
    c = num('c');
    if (A + B >= 180) return fail('The two angles must add up to less than 180°.');
    C = 180 - A - B;
    a = (c * Math.sin(rad(A))) / Math.sin(rad(C));
    b = (c * Math.sin(rad(B))) / Math.sin(rad(C));
  } else if (mode === 'AAS') {
    A = num('A');
    B = num('B');
    a = num('a');
    if (A + B >= 180) return fail('The two angles must add up to less than 180°.');
    C = 180 - A - B;
    b = (a * Math.sin(rad(B))) / Math.sin(rad(A));
    c = (a * Math.sin(rad(C))) / Math.sin(rad(A));
  } else if (mode === 'RHS') {
    c = num('c');
    b = num('b');
    if (b >= c) return fail('The hypotenuse must be longer than the other side.');
    // right angle at C: hypotenuse is AB = c
    a = Math.sqrt(c * c - b * b);
    C = 90;
    A = deg(Math.asin(a / c));
    B = 90 - A;
  } else {
    // SSA: sin B = b sin A / a. Two, one or no triangles.
    a = num('a');
    b = num('b');
    A = num('A');
    const s = (b * Math.sin(rad(A))) / a;
    if (s > 1 + 1e-12)
      return fail(
        `No triangle: side a is too short to reach the base (it would need to be at least ${f2(b * Math.sin(rad(A)))}).`,
      );
    const B1 = deg(Math.asin(Math.min(1, s)));
    const options = [];
    for (const Bx of Math.abs(s - 1) < 1e-9 ? [90] : [B1, 180 - B1]) {
      if (A + Bx < 180 - 1e-9) options.push(Bx);
    }
    if (!options.length) return fail('No triangle fits these measurements.');
    B = options[Math.min(pick, options.length - 1)];
    C = 180 - A - B;
    c = (a * Math.sin(rad(C))) / Math.sin(rad(A));
    const solutions = options.length;
    return finish(...Object.values(byAngles(a, b, c, A, B, C)), {
      solutions,
      picked: Math.min(pick, options.length - 1),
      note:
        solutions === 2
          ? 'Two different triangles fit these measurements (the ambiguous case).'
          : solutions === 1
            ? 'Exactly one triangle fits.'
            : '',
    });
  }
  const r = byAngles(a, b, c, A, B, C);
  return finish(r.sides, r.angles, { solutions: 1, picked: 0 });
}

// ------------------------------------------------------------------ the shape list
const quad = (pts, names = 'ABCD') => ({ pts, names });
export const PLANES = {
  triangle: { name: 'Triangle', sw: 'Pembetatu', params: null, tri: true },
  square: {
    name: 'Square',
    sw: 'Mraba',
    params: [P('a', 'Side', 5)],
    build: d =>
      quad([
        [0, 0],
        [d.a, 0],
        [d.a, -d.a],
        [0, -d.a],
      ]),
    sides: ['a', 'a', 'a', 'a'],
    right: [0, 1, 2, 3],
    eq: [[0, 1, 2, 3]],
  },
  rectangle: {
    name: 'Rectangle',
    sw: 'Mstatili',
    params: [P('l', 'Length', 6), P('w', 'Width', 4)],
    build: d =>
      quad([
        [0, 0],
        [d.l, 0],
        [d.l, -d.w],
        [0, -d.w],
      ]),
    sides: ['l', 'w', 'l', 'w'],
    right: [0, 1, 2, 3],
    eq: [
      [0, 2],
      [1, 3],
    ],
  },
  parallelogram: {
    name: 'Parallelogram',
    sw: 'Msambamba',
    params: [P('a', 'Base', 6), P('b', 'Slanted side', 4), P('A', 'Angle at the base (°)', 65, 1, 179)],
    build: d =>
      quad([
        [0, 0],
        [d.a, 0],
        [d.a + d.b * Math.cos(rad(180 - d.A)), -d.b * Math.sin(rad(d.A))],
        [d.b * Math.cos(rad(180 - d.A)), -d.b * Math.sin(rad(d.A))],
      ]),
    sides: ['a', 'b', 'a', 'b'],
    eq: [
      [0, 2],
      [1, 3],
    ],
    par: [
      [0, 2],
      [1, 3],
    ],
  },
  rhombus: {
    name: 'Rhombus',
    sw: 'Rombo',
    params: [P('a', 'Side', 5), P('A', 'Angle (°)', 60, 1, 179)],
    build: d =>
      quad([
        [0, 0],
        [d.a, 0],
        [d.a + d.a * Math.cos(rad(180 - d.A)), -d.a * Math.sin(rad(d.A))],
        [d.a * Math.cos(rad(180 - d.A)), -d.a * Math.sin(rad(d.A))],
      ]),
    sides: ['a', 'a', 'a', 'a'],
    eq: [[0, 1, 2, 3]],
    par: [
      [0, 2],
      [1, 3],
    ],
  },
  trapezium: {
    name: 'Trapezium',
    sw: 'Trapezium',
    params: [
      P('a', 'Bottom (parallel side)', 8),
      P('b', 'Top (parallel side)', 4),
      P('h', 'Height', 3),
      P('s', 'Slide of the top to the right', 1, -1e6),
    ],
    build: d =>
      quad([
        [0, 0],
        [d.a, 0],
        [d.s + d.b, -d.h],
        [d.s, -d.h],
      ]),
    sides: ['a', null, 'b', null],
    par: [[0, 2]],
    height: true,
  },
  polygon: {
    name: 'Regular polygon',
    sw: 'Poligoni sawa',
    params: [P('n', 'Number of sides', 6, 3, 20), P('a', 'Side', 3)],
    int: ['n'],
    build: d => ({ pts: regularPolygon(Math.round(d.n), d.a), names: '' }),
    sides: null,
    eqAll: true,
  },
  circle: { name: 'Circle', sw: 'Duara', params: [P('r', 'Radius', 3)], curve: 'circle' },
  semicircle: { name: 'Semicircle', sw: 'Nusu duara', params: [P('r', 'Radius', 3)], curve: 'semi' },
  sector: {
    name: 'Sector',
    sw: 'Kipeo cha duara',
    params: [P('r', 'Radius', 4), P('A', 'Angle (°)', 70, 1, 359)],
    curve: 'sector',
  },
  ellipse: {
    name: 'Ellipse',
    sw: 'Duaradufu',
    params: [P('a', 'Half length (a)', 4), P('b', 'Half width (b)', 2.5)],
    curve: 'ellipse',
  },
  angle: {
    name: 'Angle',
    sw: 'Pembe',
    params: [P('A', 'Angle (°)', 50, 0.5, 359.5), P('len', 'Length of the arms', 6)],
    curve: 'angle',
  },
  segment: { name: 'Line segment', sw: 'Mstari', params: [P('len', 'Length', 6)], curve: 'segment' },
};
export const PLANE_IDS = Object.keys(PLANES);
export function regularPolygon(n, a) {
  const R = a / (2 * Math.sin(Math.PI / n));
  return Array.from({ length: n }, (_, i) => [
    R * Math.cos((2 * Math.PI * i) / n + Math.PI / 2 + Math.PI / n),
    -R * Math.sin((2 * Math.PI * i) / n + Math.PI / 2 + Math.PI / n),
  ]);
}

export function checkPlane(shape, raw) {
  const def = PLANES[shape];
  if (!def) return { ok: false, error: 'Unknown shape' };
  if (def.tri) {
    const mode = TRI_MODES[raw?.mode] ? raw.mode : 'SSS';
    const dims = { mode };
    for (const p of TRI_MODES[mode].params) dims[p.key] = Number(raw?.[p.key] ?? p.def);
    if (raw?.pick != null) dims.pick = Number(raw.pick) === 1 ? 1 : 0;
    const r = solveTriangle(mode, dims, dims.pick || 0);
    return r.ok ? { ok: true, dims, solved: r } : { ok: false, error: r.error, dims };
  }
  const dims = {};
  for (const p of def.params) {
    const v = Number(raw?.[p.key] ?? p.def);
    if (!Number.isFinite(v) || v < p.min || v > p.max)
      return { ok: false, error: `${p.label} must be a number between ${p.min} and ${p.max}` };
    if (def.int?.includes(p.key) && !Number.isInteger(v))
      return { ok: false, error: `${p.label} must be a whole number` };
    dims[p.key] = v;
  }
  if (shape === 'trapezium' && dims.a === dims.b && dims.s === 0)
    return { ok: true, dims, note: 'With equal parallel sides this is a rectangle.' };
  return { ok: true, dims };
}

// ------------------------------------------------------------------ drawing
export function drawPlane(
  shape,
  rawDims,
  {
    labels = true,
    marks = true,
    unit = 'cm',
    color = INK,
    w = 2.5,
    ppu,
    target = 240,
    fill,
    vertexNames = true,
  } = {},
) {
  const def = PLANES[shape];
  const chk = checkPlane(shape, rawDims);
  if (!def || !chk.ok) throw new Error(chk.error || 'bad shape');
  const d = chk.dims;
  let pts = null,
    names = 'ABCD',
    curve = null,
    solved = null;
  const sideNames = [];
  if (def.tri) {
    solved = chk.solved;
    pts = solved.pts.map(p => [p[0], -p[1]]);
    names = 'ABC';
  } else if (def.curve) curve = def.curve;
  else {
    const b = def.build(d);
    pts = b.pts;
    names = b.names;
  }
  const geo = []; // prims in unit space (y down)
  const decos = []; // text and dimension prims
  let extent;
  const sc = k => k;
  void sc;
  // choose the scale first from the extent in units
  const box0 = (() => {
    if (pts) return V.bbox(pts);
    if (curve === 'circle') return { x: -d.r, y: -d.r, w: 2 * d.r, h: 2 * d.r, x2: d.r, y2: d.r };
    if (curve === 'semi') return { x: -d.r, y: -d.r, w: 2 * d.r, h: d.r, x2: d.r, y2: 0 };
    if (curve === 'sector') {
      const a = rad(d.A);
      const ps = [
        [0, 0],
        [d.r, 0],
        [d.r * Math.cos(a), -d.r * Math.sin(a)],
      ];
      for (let t = 0; t < a; t += 0.1) ps.push([d.r * Math.cos(t), -d.r * Math.sin(t)]);
      return V.bbox(ps);
    }
    if (curve === 'ellipse') return { x: -d.a, y: -d.b, w: 2 * d.a, h: 2 * d.b, x2: d.a, y2: d.b };
    if (curve === 'angle') {
      const a = rad(d.A);
      return V.bbox([
        [0, 0],
        [d.len, 0],
        [d.len * Math.cos(a), -d.len * Math.sin(a)],
      ]);
    }
    return { x: 0, y: 0, w: d.len, h: 0, x2: d.len, y2: 0 };
  })();
  const k = ppu || target / Math.max(box0.w, box0.h, 1e-9);
  const U = p => [(p[0] - box0.x) * k, (p[1] - box0.y) * k]; // unit -> pixel, top-left of the figure at (0,0)
  const poly = (ps, o = {}) => geo.push({ t: 'path', pts: ps, stroke: color, w, ...o });
  if (pts) {
    const P2 = pts.map(U);
    poly(P2, { closed: true, fill: fill && fill !== 'none' ? fill : null });
    const centre = V.polygonCentroid(P2);
    const n = P2.length;
    if (labels) {
      // side labels: outside each edge, using the sides named by the shape or the measured length
      for (let i = 0; i < n; i++) {
        const a = P2[i],
          b = P2[(i + 1) % n];
        const len = V.dist(pts[i], pts[(i + 1) % n]);
        let text = null;
        if (def.tri) text = `${['c', 'a', 'b'][i]} = ${f2(len)} ${unit}`;
        else if (def.sides && def.sides[i]) text = `${f2(len)} ${unit}`;
        else if (def.eqAll && i === 0) text = `${f2(len)} ${unit}`;
        else if (!def.sides && !def.eqAll) text = null;
        if (!text) continue;
        const m = V.mid(a, b);
        let nrm = V.unit(V.perp(V.sub(b, a)));
        if (V.dot(nrm, V.sub(m, centre)) < 0) nrm = V.mul(nrm, -1);
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const flip = ang > Math.PI / 2 + 1e-9 || ang < -Math.PI / 2 - 1e-9 ? ang + Math.PI : ang;
        decos.push(
          label(V.add(m, V.mul(nrm, 15)), text, {
            rot: Math.abs(flip) < 0.2 || Math.abs(Math.abs(flip) - Math.PI) < 0.2 ? 0 : flip,
            size: 14,
          }),
        );
      }
    }
    if (vertexNames && names) {
      for (let i = 0; i < n && i < names.length; i++) {
        const dir = V.unit(V.sub(P2[i], centre));
        decos.push(label(V.add(P2[i], V.mul(dir, 14)), names[i], { color: INK, size: 15, bold: true }));
      }
    }
    if (marks) {
      if (def.right)
        for (const i of def.right)
          decos.push(
            rightAngleMark(P2[i], V.sub(P2[(i + 1) % n], P2[i]), V.sub(P2[(i + n - 1) % n], P2[i]), 9),
          );
      if (def.eq)
        def.eq.forEach((grp, gi) =>
          grp.forEach(i => decos.push(...tickMarks(P2[i], P2[(i + 1) % n], gi + 1))),
        );
      if (def.par)
        def.par.forEach((grp, gi) =>
          grp.forEach(i => decos.push(...parallelMarks(P2[i], P2[(i + 1) % n], gi + 1))),
        );
      if (def.eqAll) for (let i = 0; i < n; i++) decos.push(...tickMarks(P2[i], P2[(i + 1) % n], 1));
      if (def.tri) {
        const an = solved.angles;
        const ap = [P2[0], P2[1], P2[2]];
        const A = an.A,
          B = an.B,
          C = an.C;
        const arcs = [
          [0, 1, 2, A, 'A'],
          [1, 2, 0, B, 'B'],
          [2, 0, 1, C, 'C'],
        ];
        for (const [i, j, l, val] of arcs) {
          if (Math.abs(val - 90) < 0.05)
            decos.push(rightAngleMark(ap[i], V.sub(ap[j], ap[i]), V.sub(ap[l], ap[i]), 10));
          else decos.push(...angleArc(ap[i], ap[j], ap[l], { r: 24, text: `${f2(val)}°`, size: 12 }));
        }
      }
      if (def.height) {
        const foot = [P2[3][0], P2[0][1]];
        geo.push({ t: 'path', pts: [P2[3], foot], stroke: color, w: w * 0.6, dash: [5, 4] });
        decos.push(rightAngleMark(foot, [1, 0], [0, -1], 8));
        decos.push(
          label([P2[3][0] - 14, (P2[3][1] + foot[1]) / 2 + 5], `${f2(d.h)} ${unit}`, {
            anchor: 'end',
            size: 13,
          }),
        );
      }
    }
    extent = V.bbox(P2);
  } else if (curve === 'circle' || curve === 'ellipse') {
    const rx = (curve === 'circle' ? d.r : d.a) * k,
      ry = (curve === 'circle' ? d.r : d.b) * k;
    const c = U([0, 0]);
    geo.push({
      t: 'ellipse',
      c,
      rx,
      ry,
      rot: 0,
      stroke: color,
      w,
      fill: fill && fill !== 'none' ? fill : null,
    });
    geo.push({ t: 'path', pts: [c, [c[0] + rx, c[1]]], stroke: DIM_BLUE, w: 1.4 });
    geo.push({ t: 'ellipse', c, rx: 2.6, ry: 2.6, rot: 0, stroke: color, w: 1, fill: color });
    if (labels)
      decos.push(
        label(
          [c[0] + rx / 2, c[1] - 9],
          curve === 'circle' ? `r = ${f2(d.r)} ${unit}` : `a = ${f2(d.a)} ${unit}`,
          { size: 14 },
        ),
      );
    if (labels && curve === 'ellipse') {
      geo.push({ t: 'path', pts: [c, [c[0], c[1] - ry]], stroke: DIM_BLUE, w: 1.4 });
      decos.push(label([c[0] - 6, c[1] - ry / 2], `b = ${f2(d.b)} ${unit}`, { size: 14, anchor: 'end' }));
    }
    extent = { x: c[0] - rx, y: c[1] - ry, w: 2 * rx, h: 2 * ry, x2: c[0] + rx, y2: c[1] + ry };
  } else if (curve === 'semi') {
    const r = d.r * k,
      c = U([0, 0]);
    geo.push({ t: 'ellipse', c, rx: r, ry: r, rot: 0, a0: Math.PI, a1: 2 * Math.PI, stroke: color, w });
    poly([
      [c[0] - r, c[1]],
      [c[0] + r, c[1]],
    ]);
    geo.push({
      t: 'path',
      pts: [c, [c[0] + r * Math.cos(-Math.PI / 4), c[1] + r * Math.sin(-Math.PI / 4)]],
      stroke: DIM_BLUE,
      w: 1.4,
    });
    if (labels)
      decos.push(
        label([c[0] + r * 0.35, c[1] - r * 0.52], `r = ${f2(d.r)} ${unit}`, { size: 14, anchor: 'start' }),
        label([c[0], c[1] + 18], `d = ${f2(2 * d.r)} ${unit}`, { size: 14 }),
      );
    extent = { x: c[0] - r, y: c[1] - r, w: 2 * r, h: r, x2: c[0] + r, y2: c[1] };
  } else if (curve === 'sector') {
    const r = d.r * k,
      c = U([0, 0]),
      a = rad(d.A);
    const edge = t => [c[0] + r * Math.cos(-t), c[1] + r * Math.sin(-t)];
    const arc = [];
    for (let i = 0; i <= 80; i++) arc.push(edge((a * i) / 80));
    poly([c, ...arc, c], { closed: true, fill: fill && fill !== 'none' ? fill : null });
    decos.push(
      ...angleArc(c, edge(0), edge(a), { r: Math.min(30, r * 0.3), text: `${f2(d.A)}°`, size: 13 }).map(m =>
        m.t === 'path' ? { ...m, pts: m.pts.map(p => [p[0], p[1]]) } : m,
      ),
    );
    if (labels)
      decos.push(label(V.add(V.lerp(c, edge(0), 0.5), [0, 18]), `r = ${f2(d.r)} ${unit}`, { size: 14 }));
    extent = V.bbox([c, ...arc]);
  } else if (curve === 'angle') {
    const L = d.len * k,
      c = U([0, 0]),
      a = rad(d.A);
    const e1 = [c[0] + L, c[1]],
      e2 = [c[0] + L * Math.cos(a), c[1] - L * Math.sin(a)];
    poly([e1, c, e2]);
    if (Math.abs(d.A - 90) < 0.05) decos.push(rightAngleMark(c, [1, 0], [0, -1], 14));
    else decos.push(...angleArc(c, e1, e2, { r: 34, text: `${f2(d.A)}°`, size: 14 }));
    extent = V.bbox([e1, c, e2]);
  } else {
    const L = d.len * k;
    const a = [0, 0],
      b = [L, 0];
    poly([a, b]);
    decos.push(...dimension(a, b, { off: 22, text: `${f2(d.len)} ${unit}` }));
    extent = V.bbox([a, b]);
  }
  const prims = [...geo, ...decos];
  const bb = V.bbox(
    prims.flatMap(
      m =>
        m.pts ||
        (m.p
          ? [m.p]
          : m.c
            ? [
                [m.c[0] - m.rx, m.c[1] - m.ry],
                [m.c[0] + m.rx, m.c[1] + m.ry],
              ]
            : []),
    ),
  );
  return { prims, box: bb.w || bb.h ? bb : extent, ppu: k, dims: d, solved };
}

// ------------------------------------------------------------------ area, perimeter and the working
export function planeMeasures(shape, rawDims, unit = 'cm') {
  const chk = checkPlane(shape, rawDims);
  if (!chk.ok) throw new Error(chk.error);
  const d = chk.dims,
    u2 = unit + '²',
    rows = [],
    add = (label_, working, value, u) =>
      rows.push({ label: label_, working, value: Math.round(value * 1e6) / 1e6, unit: u });
  switch (shape) {
    case 'triangle': {
      const { a, b, c } = chk.solved.sides;
      const s = (a + b + c) / 2,
        A = Math.sqrt(Math.max(0, s * (s - a) * (s - b) * (s - c)));
      add('Perimeter', `a + b + c = ${f2(a)} + ${f2(b)} + ${f2(c)}`, a + b + c, unit);
      add('Area (Heron)', `√(s(s−a)(s−b)(s−c)), s = ${f2(s)}`, A, u2);
      add(
        'Angles',
        `A = ${f2(chk.solved.angles.A)}°, B = ${f2(chk.solved.angles.B)}°, C = ${f2(chk.solved.angles.C)}°  (sum ${f2(chk.solved.angles.A + chk.solved.angles.B + chk.solved.angles.C)}°)`,
        180,
        '°',
      );
      add('Height from C onto AB', `2 × area ÷ AB = 2 × ${f2(A)} ÷ ${f2(c)}`, (2 * A) / c, unit);
      break;
    }
    case 'square':
      add('Perimeter', `4a = 4 × ${f2(d.a)}`, 4 * d.a, unit);
      add('Area', `a² = ${f2(d.a)}²`, d.a * d.a, u2);
      add('Diagonal', `a√2 = ${f2(d.a)} × √2`, d.a * Math.SQRT2, unit);
      break;
    case 'rectangle':
      add('Perimeter', `2(l + w) = 2(${f2(d.l)} + ${f2(d.w)})`, 2 * (d.l + d.w), unit);
      add('Area', `l × w = ${f2(d.l)} × ${f2(d.w)}`, d.l * d.w, u2);
      add('Diagonal', `√(l² + w²) = √(${f2(d.l ** 2)} + ${f2(d.w ** 2)})`, Math.hypot(d.l, d.w), unit);
      break;
    case 'parallelogram': {
      const h = d.b * Math.sin(rad(d.A));
      add('Perimeter', `2(a + b) = 2(${f2(d.a)} + ${f2(d.b)})`, 2 * (d.a + d.b), unit);
      add('Height', `b sin A = ${f2(d.b)} × sin ${f2(d.A)}°`, h, unit);
      add('Area', `base × height = ${f2(d.a)} × ${f2(h)}`, d.a * h, u2);
      break;
    }
    case 'rhombus': {
      const h = d.a * Math.sin(rad(d.A));
      const d1 = 2 * d.a * Math.cos(rad(d.A / 2)),
        d2 = 2 * d.a * Math.sin(rad(d.A / 2));
      add('Perimeter', `4a = 4 × ${f2(d.a)}`, 4 * d.a, unit);
      add('Area', `a² sin A = ${f2(d.a ** 2)} × sin ${f2(d.A)}°`, d.a * h, u2);
      add('Diagonals', `${f2(d1)} ${unit} and ${f2(d2)} ${unit}`, d1, unit);
      break;
    }
    case 'trapezium': {
      const left = Math.hypot(d.s, d.h),
        right = Math.hypot(d.a - d.b - d.s, d.h);
      add('Area', `½(a + b)h = ½ × (${f2(d.a)} + ${f2(d.b)}) × ${f2(d.h)}`, 0.5 * (d.a + d.b) * d.h, u2);
      add(
        'Perimeter',
        `${f2(d.a)} + ${f2(d.b)} + ${f2(left)} + ${f2(right)}`,
        d.a + d.b + left + right,
        unit,
      );
      break;
    }
    case 'polygon': {
      const n = Math.round(d.n),
        ap = d.a / (2 * Math.tan(Math.PI / n));
      add('Perimeter', `n × a = ${n} × ${f2(d.a)}`, n * d.a, unit);
      add('Apothem', `a / (2 tan(180°/n)) = ${f2(d.a)} / (2 tan ${f2(180 / n)}°)`, ap, unit);
      add('Area', `½ × perimeter × apothem = ½ × ${f2(n * d.a)} × ${f2(ap)}`, 0.5 * n * d.a * ap, u2);
      add('Each interior angle', `(n − 2) × 180° ÷ n`, ((n - 2) * 180) / n, '°');
      break;
    }
    case 'circle':
      add('Diameter', `2r = 2 × ${f2(d.r)}`, 2 * d.r, unit);
      add('Circumference', `2πr = 2 × π × ${f2(d.r)}`, 2 * Math.PI * d.r, unit);
      add('Area', `πr² = π × ${f2(d.r)}²`, Math.PI * d.r ** 2, u2);
      break;
    case 'semicircle':
      add('Curved edge', `πr = π × ${f2(d.r)}`, Math.PI * d.r, unit);
      add('Perimeter', `πr + 2r`, Math.PI * d.r + 2 * d.r, unit);
      add('Area', `½πr² = ½ × π × ${f2(d.r)}²`, 0.5 * Math.PI * d.r ** 2, u2);
      break;
    case 'sector':
      add(
        'Arc length',
        `(θ/360) × 2πr = (${f2(d.A)}/360) × 2 × π × ${f2(d.r)}`,
        (d.A / 360) * 2 * Math.PI * d.r,
        unit,
      );
      add('Perimeter', `arc + 2r`, (d.A / 360) * 2 * Math.PI * d.r + 2 * d.r, unit);
      add('Area', `(θ/360) × πr² = (${f2(d.A)}/360) × π × ${f2(d.r)}²`, (d.A / 360) * Math.PI * d.r ** 2, u2);
      break;
    case 'ellipse': {
      const h = ((d.a - d.b) / (d.a + d.b)) ** 2;
      add('Area', `πab = π × ${f2(d.a)} × ${f2(d.b)}`, Math.PI * d.a * d.b, u2);
      add(
        'Perimeter (Ramanujan)',
        `π(a+b)(1 + 3h/(10 + √(4 − 3h)))`,
        Math.PI * (d.a + d.b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h))),
        unit,
      );
      break;
    }
    case 'angle':
      add(
        'Angle',
        `${f2(d.A)}°  (${d.A < 90 ? 'acute' : d.A === 90 ? 'right' : d.A < 180 ? 'obtuse' : d.A === 180 ? 'straight' : 'reflex'})`,
        d.A,
        '°',
      );
      add('Complement', `90° − ${f2(d.A)}°`, 90 - d.A, '°');
      add('Supplement', `180° − ${f2(d.A)}°`, 180 - d.A, '°');
      break;
    default:
      add('Length', `${f2(d.len)}`, d.len, unit);
  }
  return rows;
}

registerPlaced('plane', {
  prims: o => {
    const r = drawPlane(o.shape, o.dims, {
      labels: o.labels !== false,
      marks: o.marks !== false,
      unit: o.unit || 'cm',
      color: o.color || INK,
      w: o.w || 2.5,
      ppu: o.scale,
      fill: o.fill,
    });
    const cx = r.box.x + r.box.w / 2,
      cy = r.box.y + r.box.h / 2;
    return r.prims.map(p => {
      const q = { ...p };
      if (q.pts) q.pts = q.pts.map(a => [a[0] - cx, a[1] - cy]);
      if (q.c) q.c = [q.c[0] - cx, q.c[1] - cy];
      if (q.p) q.p = [q.p[0] - cx, q.p[1] - cy];
      return q;
    });
  },
});
