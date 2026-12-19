// Solids: exact 3D shapes from their dimensions, drawn in oblique, isometric or orthographic projection with hidden
// edges dashed, dimension labels, and the volume / area working. Used by the "Make it accurate" tool and the Solids tool.
import * as V from './vec.js';
import { registerPlaced } from './scene.js';
import { dimension } from './draw.js';

const D3 = {
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  unit: a => {
    const l = Math.hypot(a[0], a[1], a[2]);
    return l < 1e-12 ? [0, 0, 0] : [a[0] / l, a[1] / l, a[2] / l];
  },
};
export { D3 };

// ------------------------------------------------------------------ projections
// A projection is two rows (screen x, screen y with y UP) acting on [x, y, z]; z is up, y is depth (away from the viewer).
export const VIEWS = {
  oblique: {
    name: 'Oblique (cabinet)',
    P: [
      [1, 0.5 * Math.cos(Math.PI / 4), 0],
      [0, 0.5 * Math.sin(Math.PI / 4), 1],
    ],
  },
  iso: {
    name: 'Isometric',
    P: [
      [Math.cos(Math.PI / 6), -Math.cos(Math.PI / 6), 0],
      [Math.sin(Math.PI / 6), Math.sin(Math.PI / 6), 1],
    ],
  },
  front: {
    name: 'Front view',
    P: [
      [1, 0, 0],
      [0, 0, 1],
    ],
    v: [0, -1, 0],
  },
  top: {
    name: 'Top view (plan)',
    P: [
      [1, 0, 0],
      [0, 1, 0],
    ],
    v: [0, 0, 1],
  },
  side: {
    name: 'Side view (from the right)',
    P: [
      [0, 1, 0],
      [0, 0, 1],
    ],
    v: [1, 0, 0],
  },
  left: {
    name: 'End view (from the left)',
    P: [
      [0, -1, 0],
      [0, 0, 1],
    ],
    v: [-1, 0, 0],
  },
};
// Direction pointing to the viewer: perpendicular to both rows of P, signed so the viewer sees the top and the front.
export function viewDir(view) {
  const def = VIEWS[view] || VIEWS.oblique;
  if (def.v) return def.v;
  let d = D3.unit(D3.cross(def.P[0], def.P[1]));
  if (d[2] < 0) d = D3.mul(d, -1);
  if (d[1] > 0) d = D3.mul(d, 1); // the viewer is above; the sign of y follows from the rows
  return d;
}
export const project = (P, p) => [
  P[0][0] * p[0] + P[0][1] * p[1] + P[0][2] * p[2],
  -(P[1][0] * p[0] + P[1][1] * p[1] + P[1][2] * p[2]),
];

// ------------------------------------------------------------------ polyhedra: vertices + faces
const poly = (verts, faces) => ({ kind: 'poly', verts, faces });
const regularBase = (n, edge) => {
  const R = edge / (2 * Math.sin(Math.PI / n));
  return Array.from({ length: n }, (_, i) => [
    R * Math.cos((2 * Math.PI * i) / n - Math.PI / 2),
    R * Math.sin((2 * Math.PI * i) / n - Math.PI / 2),
  ]);
};
function prismOf(base, h) {
  const n = base.length;
  const verts = [...base.map(p => [p[0], p[1], 0]), ...base.map(p => [p[0], p[1], h])];
  const faces = [Array.from({ length: n }, (_, i) => i), Array.from({ length: n }, (_, i) => n + i)];
  for (let i = 0; i < n; i++) faces.push([i, (i + 1) % n, n + ((i + 1) % n), n + i]);
  return poly(verts, faces);
}
// A prism lying on its side: the base polygon is in the front plane (x, z) and the length runs away from the viewer.
function prismAlongY(base, len) {
  const n = base.length;
  const verts = [...base.map(p => [p[0], 0, p[1]]), ...base.map(p => [p[0], len, p[1]])];
  const faces = [Array.from({ length: n }, (_, i) => i), Array.from({ length: n }, (_, i) => n + i)];
  for (let i = 0; i < n; i++) faces.push([i, (i + 1) % n, n + ((i + 1) % n), n + i]);
  return poly(verts, faces);
}
function pyramidOf(base, h, apex) {
  const n = base.length;
  const c = apex || [base.reduce((s, p) => s + p[0], 0) / n, base.reduce((s, p) => s + p[1], 0) / n];
  const verts = [...base.map(p => [p[0], p[1], 0]), [c[0], c[1], h]];
  const faces = [Array.from({ length: n }, (_, i) => i)];
  for (let i = 0; i < n; i++) faces.push([i, (i + 1) % n, n]);
  return poly(verts, faces);
}
// Triangle from three side lengths (SSS), first side on the x axis; null when the sides cannot close.
export function triangleFromSides(a, b, c) {
  if (a <= 0 || b <= 0 || c <= 0 || a + b <= c + 1e-9 || a + c <= b + 1e-9 || b + c <= a + 1e-9) return null;
  const x = (a * a + c * c - b * b) / (2 * a);
  const y = Math.sqrt(Math.max(0, c * c - x * x));
  return [
    [0, 0],
    [a, 0],
    [x, y],
  ];
}

const P = (key, label, def, min = 0.0001, hint = '') => ({ key, label, def, min, hint });
export const SOLIDS = {
  cube: {
    name: 'Cube',
    sw: 'Mchemraba',
    params: [P('a', 'Edge', 4)],
    build: d =>
      prismOf(
        [
          [0, 0],
          [d.a, 0],
          [d.a, d.a],
          [0, d.a],
        ],
        d.a,
      ),
  },
  cuboid: {
    name: 'Cuboid',
    sw: 'Kasha la mstatili',
    params: [P('l', 'Length', 6), P('w', 'Width', 4), P('h', 'Height', 3)],
    build: d =>
      prismOf(
        [
          [0, 0],
          [d.l, 0],
          [d.l, d.w],
          [0, d.w],
        ],
        d.h,
      ),
  },
  triprism: {
    name: 'Triangular prism',
    sw: 'Prismu ya pembetatu',
    params: [P('a', 'Side a', 4), P('b', 'Side b', 3), P('c', 'Side c', 5), P('h', 'Length', 6)],
    check: d =>
      triangleFromSides(d.a, d.b, d.c)
        ? null
        : 'The three sides cannot make a triangle (the two shorter sides must add up to more than the longest).',
    build: d => prismAlongY(triangleFromSides(d.a, d.b, d.c), d.h),
  },
  prism: {
    name: 'Prism with regular base',
    sw: 'Prismu ya msingi sawa',
    params: [P('n', 'Sides of the base', 6, 3), P('a', 'Base edge', 3), P('h', 'Height', 5)],
    int: ['n'],
    max: { n: 12 },
    build: d => prismOf(regularBase(Math.round(d.n), d.a), d.h),
  },
  pyramid: {
    name: 'Rectangular pyramid',
    sw: 'Piramidi ya mstatili',
    params: [P('l', 'Base length', 6), P('w', 'Base width', 4), P('h', 'Height', 5)],
    build: d =>
      pyramidOf(
        [
          [0, 0],
          [d.l, 0],
          [d.l, d.w],
          [0, d.w],
        ],
        d.h,
      ),
  },
  spyramid: {
    name: 'Pyramid with regular base',
    sw: 'Piramidi ya msingi sawa',
    params: [P('n', 'Sides of the base', 4, 3), P('a', 'Base edge', 4), P('h', 'Height', 5)],
    int: ['n'],
    max: { n: 12 },
    build: d => pyramidOf(regularBase(Math.round(d.n), d.a), d.h),
  },
  tetra: {
    name: 'Triangular pyramid (tetrahedron)',
    sw: 'Tetrahedroni',
    params: [
      P('a', 'Base side a', 4),
      P('b', 'Base side b', 4),
      P('c', 'Base side c', 4),
      P('h', 'Height', 4),
    ],
    check: d => (triangleFromSides(d.a, d.b, d.c) ? null : 'The base sides cannot make a triangle.'),
    build: d => pyramidOf(triangleFromSides(d.a, d.b, d.c), d.h),
  },
  frustum: {
    name: 'Square frustum',
    sw: 'Piramidi iliyokatwa',
    params: [P('a', 'Bottom edge', 6), P('b', 'Top edge', 3), P('h', 'Height', 4)],
    check: d => (d.b >= d.a ? 'The top edge must be shorter than the bottom edge.' : null),
    build: d => {
      const o = (d.a - d.b) / 2;
      const verts = [
        [0, 0, 0],
        [d.a, 0, 0],
        [d.a, d.a, 0],
        [0, d.a, 0],
        [o, o, d.h],
        [o + d.b, o, d.h],
        [o + d.b, o + d.b, d.h],
        [o, o + d.b, d.h],
      ];
      return poly(verts, [
        [0, 1, 2, 3],
        [4, 5, 6, 7],
        [0, 1, 5, 4],
        [1, 2, 6, 5],
        [2, 3, 7, 6],
        [3, 0, 4, 7],
      ]);
    },
  },
  cylinder: {
    name: 'Cylinder',
    sw: 'Silinda',
    params: [P('r', 'Radius', 3), P('h', 'Height', 6)],
    build: d => ({ kind: 'cyl', r: d.r, h: d.h }),
  },
  cone: {
    name: 'Cone',
    sw: 'Koni',
    params: [P('r', 'Radius', 3), P('h', 'Height', 6)],
    build: d => ({ kind: 'cone', r: d.r, h: d.h }),
  },
  sphere: {
    name: 'Sphere',
    sw: 'Tufe',
    params: [P('r', 'Radius', 3)],
    build: d => ({ kind: 'sphere', r: d.r }),
  },
  hemisphere: {
    name: 'Hemisphere',
    sw: 'Nusu tufe',
    params: [P('r', 'Radius', 3)],
    build: d => ({ kind: 'hemi', r: d.r }),
  },
};
export const SOLID_IDS = Object.keys(SOLIDS);

// Checks the dimensions a person typed; returns { ok, dims, error } with every value a finite positive number.
export function checkDims(shape, raw) {
  const def = SOLIDS[shape];
  if (!def) return { ok: false, error: 'Unknown shape' };
  const dims = {};
  for (const p of def.params) {
    const v = Number(raw?.[p.key] ?? p.def);
    if (!Number.isFinite(v) || v < p.min)
      return { ok: false, error: `${p.label} must be a number greater than 0` };
    if (v > 1e6) return { ok: false, error: `${p.label} is too large` };
    if (def.int?.includes(p.key) && !Number.isInteger(v))
      return { ok: false, error: `${p.label} must be a whole number` };
    if (def.max?.[p.key] && v > def.max[p.key])
      return { ok: false, error: `${p.label} can be at most ${def.max[p.key]}` };
    dims[p.key] = v;
  }
  const err = def.check?.(dims);
  return err ? { ok: false, error: err, dims } : { ok: true, dims };
}

// ------------------------------------------------------------------ polyhedron analysis
function analyse(model) {
  const { verts, faces } = model;
  const cen = D3.mul(
    verts.reduce((s, v) => D3.add(s, v), [0, 0, 0]),
    1 / verts.length,
  );
  const fs = faces.map(idx => {
    let n = [0, 0, 0];
    for (let i = 0; i < idx.length; i++)
      n = D3.add(n, D3.cross(verts[idx[i]], verts[idx[(i + 1) % idx.length]]));
    const area = D3.len(n) / 2;
    n = D3.unit(n);
    const fc = D3.mul(
      idx.reduce((s, i) => D3.add(s, verts[i]), [0, 0, 0]),
      1 / idx.length,
    );
    if (D3.dot(n, D3.sub(fc, cen)) < 0) n = D3.mul(n, -1);
    return { idx, n, area };
  });
  const edges = new Map();
  fs.forEach((f, fi) => {
    for (let i = 0; i < f.idx.length; i++) {
      const a = f.idx[i],
        b = f.idx[(i + 1) % f.idx.length];
      const key = a < b ? a + '-' + b : b + '-' + a;
      if (!edges.has(key)) edges.set(key, { a: Math.min(a, b), b: Math.max(a, b), faces: [] });
      edges.get(key).faces.push(fi);
    }
  });
  let vol = 0;
  for (const f of fs)
    for (let i = 1; i < f.idx.length - 1; i++)
      vol += D3.dot(verts[f.idx[0]], D3.cross(verts[f.idx[i]], verts[f.idx[i + 1]])) / 6;
  return {
    cen,
    faces: fs,
    edges: [...edges.values()],
    volume: Math.abs(vol),
    area: fs.reduce((s, f) => s + f.area, 0),
  };
}

// ------------------------------------------------------------------ drawing
const unitCircle = (r, z, n = 72) =>
  Array.from({ length: n + 1 }, (_, i) => [
    r * Math.cos((2 * Math.PI * i) / n),
    r * Math.sin((2 * Math.PI * i) / n),
    z,
  ]);
// Splits a closed sampled curve into runs that are visible or hidden according to vis(point-index).
function runs(pts, vis) {
  const out = [];
  let cur = null;
  pts.forEach((p, i) => {
    const v = vis(i, p);
    if (!cur || cur.v !== v) {
      if (cur) cur.pts.push(p);
      cur = { v, pts: [p] };
      out.push(cur);
    } else cur.pts.push(p);
  });
  return out;
}
const rightAngle = (P2, corner, u, v, s = 8) => {
  const a = project(P2, D3.add(corner, D3.mul(D3.unit(u), s))),
    b = project(P2, D3.add(corner, D3.add(D3.mul(D3.unit(u), s), D3.mul(D3.unit(v), s)))),
    c = project(P2, D3.add(corner, D3.mul(D3.unit(v), s)));
  return [a, b, c];
};

// Builds the picture of a solid. Returns { prims, box, labels, info } in unit space (1 unit = ppu pixels afterwards).
export function drawSolid(
  shape,
  dims,
  {
    view = 'oblique',
    labels = true,
    hidden = true,
    unit = 'cm',
    color = '#14201c',
    w = 2.5,
    ppu,
    target = 240,
    fill,
  } = {},
) {
  const def = SOLIDS[shape];
  const chk = checkDims(shape, dims);
  if (!def || !chk.ok) throw new Error(chk.error || 'bad solid');
  const d = chk.dims;
  const vd = VIEWS[view] || VIEWS.oblique;
  const P2 = vd.P,
    vv = viewDir(view);
  const m = def.build(d);
  const vis = [],
    hid = [],
    notes = [];
  const lab = []; // { a:[3D], b:[3D], text }
  const ang = []; // right-angle marks as 2D point triples in unit space
  const dash = []; // extra dashed helper lines in 3D (height, radius)
  let allPts = []; // 3D points to take the bounding box from
  const fmtv = x => V.fmt(x, 2);
  const L = t => `${t}`;
  if (m.kind === 'poly') {
    const an = analyse(m);
    allPts = m.verts;
    for (const e of an.edges) {
      const front = e.faces.some(fi => D3.dot(an.faces[fi].n, vv) > 1e-6);
      const seg = [project(P2, m.verts[e.a]), project(P2, m.verts[e.b])];
      (front ? vis : hid).push(seg);
    }
    const centre = V.mul(project(P2, an.cen), 1);
    m.centre = centre;
    if (labels) {
      const vs = m.verts;
      if (shape === 'cube') lab.push({ a: vs[0], b: vs[1], text: `${fmtv(d.a)}` });
      if (shape === 'cuboid')
        lab.push(
          { a: vs[0], b: vs[1], text: `${fmtv(d.l)} ${unit}` },
          { a: vs[1], b: vs[2], text: `${fmtv(d.w)} ${unit}` },
          { a: vs[0], b: vs[4], text: `${fmtv(d.h)} ${unit}` },
        );
      if (shape === 'cube')
        lab.splice(
          0,
          1,
          { a: vs[0], b: vs[1], text: `${fmtv(d.a)} ${unit}` },
          { a: vs[0], b: vs[4], text: `${fmtv(d.a)} ${unit}` },
          { a: vs[1], b: vs[2], text: `${fmtv(d.a)} ${unit}` },
        );
      if (shape === 'triprism')
        lab.push(
          { a: vs[0], b: vs[1], text: `${fmtv(d.a)} ${unit}` },
          { a: vs[1], b: vs[2], text: `${fmtv(d.b)} ${unit}` },
          { a: vs[2], b: vs[0], text: `${fmtv(d.c)} ${unit}` },
          { a: vs[1], b: vs[4], text: `${fmtv(d.h)} ${unit}` },
        );
      if (shape === 'prism') {
        const n = Math.round(d.n);
        lab.push(
          { a: vs[0], b: vs[1], text: `${fmtv(d.a)} ${unit}` },
          { a: vs[1], b: vs[n + 1], text: `${fmtv(d.h)} ${unit}` },
        );
      }
      if (shape === 'pyramid') {
        lab.push(
          { a: vs[0], b: vs[1], text: `${fmtv(d.l)} ${unit}` },
          { a: vs[1], b: vs[2], text: `${fmtv(d.w)} ${unit}` },
        );
        const foot = [d.l / 2, d.w / 2, 0];
        dash.push({ a: foot, b: vs[4], text: `${fmtv(d.h)} ${unit}` });
        ang.push({ at: foot, u: [1, 0, 0], v: [0, 0, 1] });
      }
      if (shape === 'spyramid') {
        const n = Math.round(d.n);
        const foot = [vs[n][0], vs[n][1], 0];
        lab.push({ a: vs[0], b: vs[1], text: `${fmtv(d.a)} ${unit}` });
        dash.push({ a: foot, b: vs[n], text: `${fmtv(d.h)} ${unit}` });
        ang.push({ at: foot, u: [1, 0, 0], v: [0, 0, 1] });
      }
      if (shape === 'tetra') {
        lab.push(
          { a: vs[0], b: vs[1], text: `${fmtv(d.a)} ${unit}` },
          { a: vs[1], b: vs[2], text: `${fmtv(d.b)} ${unit}` },
          { a: vs[2], b: vs[0], text: `${fmtv(d.c)} ${unit}` },
        );
        const foot = [vs[3][0], vs[3][1], 0];
        dash.push({ a: foot, b: vs[3], text: `${fmtv(d.h)} ${unit}` });
        ang.push({ at: foot, u: [1, 0, 0], v: [0, 0, 1] });
      }
      if (shape === 'frustum') {
        lab.push(
          { a: vs[0], b: vs[1], text: `${fmtv(d.a)} ${unit}` },
          { a: vs[4], b: vs[5], text: `${fmtv(d.b)} ${unit}` },
        );
        const foot = [vs[4][0], vs[4][1], 0];
        dash.push({ a: foot, b: vs[4], text: `${fmtv(d.h)} ${unit}` });
        ang.push({ at: foot, u: [1, 0, 0], v: [0, 0, 1] });
      }
    }
    m._an = an;
  } else if (m.kind === 'cyl' || m.kind === 'cone') {
    const r = m.r,
      h = m.h,
      isCone = m.kind === 'cone';
    const vh = [vv[0], vv[1]],
      vhl = Math.hypot(vh[0], vh[1]);
    allPts = [...unitCircle(r, 0, 24), ...(isCone ? [[0, 0, h]] : unitCircle(r, h, 24))];
    const sideVisible = th => {
      const nrm = isCone ? [h * Math.cos(th), h * Math.sin(th), r] : [Math.cos(th), Math.sin(th), 0];
      return D3.dot(nrm, vv) > 1e-9;
    };
    const base = unitCircle(r, 0);
    for (const run of runs(base, i => sideVisible((2 * Math.PI * Math.min(i, 71.5)) / 72)))
      (run.v ? vis : hid).push(run.pts.map(p => project(P2, p)));
    if (!isCone) vis.push(unitCircle(r, h).map(p => project(P2, p)));
    // silhouette generators
    if (vhl > 1e-6) {
      const phi = Math.atan2(vh[1], vh[0]);
      let ths;
      if (isCone) {
        const c = (-r * vv[2]) / (h * vhl);
        ths = Math.abs(c) <= 1 ? [phi + Math.acos(c), phi - Math.acos(c)] : [];
      } else ths = [phi + Math.PI / 2, phi - Math.PI / 2];
      for (const th of ths) {
        const bp = [r * Math.cos(th), r * Math.sin(th), 0];
        vis.push([project(P2, bp), project(P2, isCone ? [0, 0, h] : [bp[0], bp[1], h])]);
      }
    }
    if (labels) {
      dash.push({ a: [0, 0, 0], b: [0, 0, h], text: `${fmtv(h)} ${unit}` });
      ang.push({ at: [0, 0, 0], u: [1, 0, 0], v: [0, 0, 1] });
      lab.push({ a: [0, 0, 0], b: [r, 0, 0], text: `${fmtv(r)} ${unit}`, dashed: true });
      if (isCone)
        lab.push({ a: [r, 0, 0], b: [0, 0, h], text: `${fmtv(Math.hypot(r, h))} ${unit}`, hint: 'slant' });
    }
    m.centre = project(P2, [0, 0, h / 2]);
  } else {
    // sphere and hemisphere: the outline is the projection of the sphere, an ellipse with matrix P Pᵀ
    const r = m.r;
    const a11 = P2[0][0] ** 2 + P2[0][1] ** 2 + P2[0][2] ** 2,
      a22 = P2[1][0] ** 2 + P2[1][1] ** 2 + P2[1][2] ** 2,
      a12 = P2[0][0] * P2[1][0] + P2[0][1] * P2[1][1] + P2[0][2] * P2[1][2];
    const tr = a11 + a22,
      det = a11 * a22 - a12 * a12,
      disc = Math.sqrt(Math.max(0, (tr * tr) / 4 - det));
    const l1 = tr / 2 + disc,
      l2 = Math.max(tr / 2 - disc, 1e-12);
    const th = 0.5 * Math.atan2(2 * a12, a11 - a22);
    const rx = r * Math.sqrt(l1),
      ry = r * Math.sqrt(l2);
    const hemi = m.kind === 'hemi';
    allPts = [
      [r, 0, 0],
      [-r, 0, 0],
      [0, r, 0],
      [0, -r, 0],
      [0, 0, r],
      [0, 0, hemi ? 0 : -r],
    ];
    if (!hemi) vis.push({ ellipse: { c: [0, 0], rx, ry, rot: -th } });
    const eq = unitCircle(r, 0);
    for (const run of runs(eq, (i, p) => D3.dot([p[0], p[1], 0], vv) > 1e-9 || (hemi && false)))
      (run.v ? vis : hid).push(run.pts.map(p => project(P2, p)));
    if (hemi) {
      // dome outline: half of the sphere outline above the base, found by sampling the projected dome silhouette
      const dome = [];
      for (let i = 0; i <= 90; i++) {
        const t = (Math.PI * i) / 90;
        const q = D3.add(D3.mul([Math.cos(t), 0, 0], r), [0, 0, 0]);
        dome.push(q);
      }
      // silhouette of the dome = tangent points of rays along vv: points p with p·vv = 0 on the sphere and z >= 0
      const n1 = D3.unit(
        D3.cross(vv, [0, 0, 1]).every(x => Math.abs(x) < 1e-9) ? [1, 0, 0] : D3.cross(vv, [0, 0, 1]),
      );
      const n2 = D3.unit(D3.cross(vv, n1));
      const sil = [];
      for (let i = 0; i <= 120; i++) {
        const t = (2 * Math.PI * i) / 120;
        const p = D3.add(D3.mul(n1, r * Math.cos(t)), D3.mul(n2, r * Math.sin(t)));
        if (p[2] >= -1e-9) sil.push(project(P2, p));
        else if (sil.length) sil.push(null);
      }
      let cur = [];
      for (const p of sil) {
        if (p) cur.push(p);
        else if (cur.length) {
          vis.push(cur);
          cur = [];
        }
      }
      if (cur.length) vis.push(cur);
      void dome;
    }
    if (labels) lab.push({ a: [0, 0, 0], b: [r, 0, 0], text: `${fmtv(r)} ${unit}`, dashed: true });
    m.centre = [0, 0];
  }
  // 2D bounding box in unit space
  const pts2 = allPts.map(p => project(P2, p));
  for (const s of [...vis, ...hid]) if (Array.isArray(s) && Array.isArray(s[0])) pts2.push(...s);
  for (const s of vis)
    if (s?.ellipse)
      pts2.push(
        [s.ellipse.c[0] - s.ellipse.rx, s.ellipse.c[1] - s.ellipse.ry],
        [s.ellipse.c[0] + s.ellipse.rx, s.ellipse.c[1] + s.ellipse.ry],
      );
  const bb = V.bbox(pts2);
  const k = ppu || target / Math.max(bb.w, bb.h, 1e-9);
  const sc = p => [p[0] * k, p[1] * k];
  const prims = [];
  const ln = (pts, o = {}) => prims.push({ t: 'path', pts: pts.map(sc), stroke: color, w, ...o });
  if (hidden) for (const s of hid) ln(s, { dash: [w * 3, w * 2.5], op: 0.7 });
  for (const s of vis) {
    if (s?.ellipse)
      prims.push({
        t: 'ellipse',
        c: sc(s.ellipse.c),
        rx: s.ellipse.rx * k,
        ry: s.ellipse.ry * k,
        rot: s.ellipse.rot,
        stroke: color,
        w,
        fill: null,
      });
    else ln(s);
  }
  for (const dsh of dash)
    ln([project(P2, dsh.a), project(P2, dsh.b)], { dash: [w * 3, w * 2.5], w: w * 0.8, op: 0.85 });
  for (const a of ang) ln(rightAngle(P2, a.at, a.u, a.v, 7 / k), { w: w * 0.7 });
  const cen = m.centre || V.boxCentre(bb);
  const outBox = { x: bb.x * k, y: bb.y * k, w: bb.w * k, h: bb.h * k, x2: bb.x2 * k, y2: bb.y2 * k };
  if (labels) {
    const size = 15;
    for (const l of [...lab, ...dash]) {
      const a = project(P2, l.a),
        b = project(P2, l.b);
      const mid = V.mid(a, b);
      let dir = V.unit(V.perp(V.sub(b, a)));
      if (V.dot(dir, V.sub(mid, cen)) < 0) dir = V.mul(dir, -1);
      if (l.dashed) ln([a, b], { dash: [w * 3, w * 2.5], w: w * 0.8, op: 0.85 });
      const off = (size * 0.9) / k;
      const tp = V.add(
        mid,
        V.mul(dir, off + (Math.abs(dir[0]) > 0.5 ? (l.text.length * size * 0.25) / k : 0)),
      );
      prims.push({
        t: 'text',
        p: [tp[0] * k, tp[1] * k + size * 0.35],
        s: l.text,
        size,
        color: '#1d5fa8',
        font: 'sans',
        bold: true,
        anchor: 'middle',
        rot: 0,
        halo: '#ffffff',
      });
    }
  }
  return {
    prims,
    box: outBox,
    ppu: k,
    dims: d,
    view,
    model: m.kind === 'poly' ? { verts: m.verts, faces: m.faces } : { kind: m.kind },
  };
}

// ------------------------------------------------------------------ measures and the written working
const sq = x => x * x;
export function solidMeasures(shape, dims, unit = 'cm') {
  const chk = checkDims(shape, dims);
  if (!chk.ok) throw new Error(chk.error);
  const d = chk.dims,
    m = SOLIDS[shape].build(d),
    f = x => V.fmt(x, 2),
    u2 = unit + '²',
    u3 = unit + '³';
  const rows = [];
  const add = (label, working, value, u) =>
    rows.push({ label, working, value: Math.round(value * 1e6) / 1e6, unit: u });
  if (m.kind === 'poly') {
    const an = analyse(m);
    if (shape === 'cube') {
      add('Volume', `a³ = ${f(d.a)}³`, d.a ** 3, u3);
      add('Total surface area', `6a² = 6 × ${f(d.a)}²`, 6 * sq(d.a), u2);
      add('Face diagonal', `a√2 = ${f(d.a)} × √2`, d.a * Math.SQRT2, unit);
      add('Space diagonal', `a√3 = ${f(d.a)} × √3`, d.a * Math.sqrt(3), unit);
    } else if (shape === 'cuboid') {
      add('Volume', `l × w × h = ${f(d.l)} × ${f(d.w)} × ${f(d.h)}`, d.l * d.w * d.h, u3);
      add(
        'Total surface area',
        `2(lw + lh + wh) = 2(${f(d.l * d.w)} + ${f(d.l * d.h)} + ${f(d.w * d.h)})`,
        2 * (d.l * d.w + d.l * d.h + d.w * d.h),
        u2,
      );
      add(
        'Space diagonal',
        `√(l² + w² + h²) = √(${f(sq(d.l))} + ${f(sq(d.w))} + ${f(sq(d.h))})`,
        Math.sqrt(sq(d.l) + sq(d.w) + sq(d.h)),
        unit,
      );
    } else if (shape === 'triprism') {
      const s = (d.a + d.b + d.c) / 2,
        A = Math.sqrt(Math.max(0, s * (s - d.a) * (s - d.b) * (s - d.c)));
      add('Area of the triangle (Heron)', `√(s(s−a)(s−b)(s−c)), s = ${f(s)}`, A, u2);
      add('Volume', `triangle area × length = ${f(A)} × ${f(d.h)}`, A * d.h, u3);
      add(
        'Total surface area',
        `2 × ${f(A)} + (${f(d.a + d.b + d.c)}) × ${f(d.h)}`,
        2 * A + (d.a + d.b + d.c) * d.h,
        u2,
      );
    } else if (shape === 'prism') {
      const n = Math.round(d.n),
        A = (n * sq(d.a)) / (4 * Math.tan(Math.PI / n));
      add('Area of the base', `n a² / (4 tan(180°/n)) with n = ${n}`, A, u2);
      add('Volume', `base area × h = ${f(A)} × ${f(d.h)}`, A * d.h, u3);
      add('Total surface area', `2 × ${f(A)} + ${n} × ${f(d.a)} × ${f(d.h)}`, 2 * A + n * d.a * d.h, u2);
    } else if (shape === 'pyramid') {
      add('Volume', `⅓ × l × w × h = ⅓ × ${f(d.l)} × ${f(d.w)} × ${f(d.h)}`, (d.l * d.w * d.h) / 3, u3);
      const s1 = Math.sqrt(sq(d.h) + sq(d.w / 2)),
        s2 = Math.sqrt(sq(d.h) + sq(d.l / 2));
      add(
        'Slant height on the length side',
        `√(h² + (w/2)²) = √(${f(sq(d.h))} + ${f(sq(d.w / 2))})`,
        s1,
        unit,
      );
      add(
        'Slant height on the width side',
        `√(h² + (l/2)²) = √(${f(sq(d.h))} + ${f(sq(d.l / 2))})`,
        s2,
        unit,
      );
      add('Total surface area', `lw + l × s₁ + w × s₂`, d.l * d.w + d.l * s1 + d.w * s2, u2);
    } else if (shape === 'spyramid') {
      const n = Math.round(d.n),
        A = (n * sq(d.a)) / (4 * Math.tan(Math.PI / n)),
        ap = d.a / (2 * Math.tan(Math.PI / n)),
        sl = Math.sqrt(sq(d.h) + sq(ap));
      add('Area of the base', `n a² / (4 tan(180°/n)), n = ${n}`, A, u2);
      add('Volume', `⅓ × ${f(A)} × ${f(d.h)}`, (A * d.h) / 3, u3);
      add('Slant height', `√(h² + apothem²) = √(${f(sq(d.h))} + ${f(sq(ap))})`, sl, unit);
      add(
        'Total surface area',
        `base + ½ × perimeter × slant = ${f(A)} + ½ × ${f(n * d.a)} × ${f(sl)}`,
        A + 0.5 * n * d.a * sl,
        u2,
      );
    } else if (shape === 'tetra') {
      const s = (d.a + d.b + d.c) / 2,
        A = Math.sqrt(Math.max(0, s * (s - d.a) * (s - d.b) * (s - d.c)));
      add('Area of the base (Heron)', `√(s(s−a)(s−b)(s−c)), s = ${f(s)}`, A, u2);
      add('Volume', `⅓ × ${f(A)} × ${f(d.h)}`, (A * d.h) / 3, u3);
      add('Total surface area (from the 3D model)', 'sum of the four faces', an.area, u2);
    } else if (shape === 'frustum') {
      const V1 = (d.h / 3) * (sq(d.a) + d.a * d.b + sq(d.b));
      add(
        'Volume',
        `h/3 × (a² + ab + b²) = ${f(d.h / 3)} × (${f(sq(d.a))} + ${f(d.a * d.b)} + ${f(sq(d.b))})`,
        V1,
        u3,
      );
      const sl = Math.sqrt(sq(d.h) + sq((d.a - d.b) / 2));
      add('Slant height', `√(h² + ((a−b)/2)²)`, sl, unit);
      add('Total surface area', `a² + b² + 2(a + b) × slant`, sq(d.a) + sq(d.b) + 2 * (d.a + d.b) * sl, u2);
    }
    // the generic model gives the same volume and area: used as a cross-check, never shown twice
    rows.check = { volume: an.volume, area: an.area };
  } else if (m.kind === 'cyl') {
    add('Base area', `πr² = π × ${f(d.r)}²`, Math.PI * sq(d.r), u2);
    add('Volume', `πr²h = π × ${f(d.r)}² × ${f(d.h)}`, Math.PI * sq(d.r) * d.h, u3);
    add('Curved surface area', `2πrh = 2 × π × ${f(d.r)} × ${f(d.h)}`, 2 * Math.PI * d.r * d.h, u2);
    add(
      'Total surface area',
      `2πr(r + h) = 2 × π × ${f(d.r)} × ${f(d.r + d.h)}`,
      2 * Math.PI * d.r * (d.r + d.h),
      u2,
    );
  } else if (m.kind === 'cone') {
    const sl = Math.hypot(d.r, d.h);
    add('Slant height', `l = √(r² + h²) = √(${f(sq(d.r))} + ${f(sq(d.h))})`, sl, unit);
    add('Volume', `⅓πr²h = ⅓ × π × ${f(d.r)}² × ${f(d.h)}`, (Math.PI * sq(d.r) * d.h) / 3, u3);
    add('Curved surface area', `πrl = π × ${f(d.r)} × ${f(sl)}`, Math.PI * d.r * sl, u2);
    add('Total surface area', `πr(r + l) = π × ${f(d.r)} × ${f(d.r + sl)}`, Math.PI * d.r * (d.r + sl), u2);
  } else if (m.kind === 'sphere') {
    add('Volume', `4/3 πr³ = 4/3 × π × ${f(d.r)}³`, (4 / 3) * Math.PI * d.r ** 3, u3);
    add('Surface area', `4πr² = 4 × π × ${f(d.r)}²`, 4 * Math.PI * sq(d.r), u2);
  } else {
    add('Volume', `2/3 πr³ = 2/3 × π × ${f(d.r)}³`, (2 / 3) * Math.PI * d.r ** 3, u3);
    add('Curved surface area', `2πr² = 2 × π × ${f(d.r)}²`, 2 * Math.PI * sq(d.r), u2);
    add('Total surface area', `3πr² = 3 × π × ${f(d.r)}²`, 3 * Math.PI * sq(d.r), u2);
  }
  return rows;
}
export const workingText = (shape, dims, unit) =>
  solidMeasures(shape, dims, unit)
    .map(r => `${r.label}: ${r.working} = ${V.fmt(r.value, 2)} ${r.unit}`)
    .join('\n');

// ------------------------------------------------------------------ the board kind
function solidPrims(o) {
  if (o.view === 'three') {
    const tv = threeViews(o.shape, o.dims, {
      unit: o.unit || 'cm',
      color: o.color || '#14201c',
      w: o.w || 2,
      ppu: o.scale || 18,
    });
    const bb = V.bbox(tv.prims.flatMap(m => m.pts || (m.c ? [m.c] : m.p ? [m.p] : [])));
    const cx = bb.x + bb.w / 2,
      cy = bb.y + bb.h / 2;
    return tv.prims.map(p => ({
      ...p,
      ...(p.pts ? { pts: p.pts.map(a => [a[0] - cx, a[1] - cy]) } : {}),
      ...(p.c ? { c: [p.c[0] - cx, p.c[1] - cy] } : {}),
      ...(p.p ? { p: [p.p[0] - cx, p.p[1] - cy] } : {}),
    }));
  }
  const r = drawSolid(o.shape, o.dims, {
    view: o.view || 'oblique',
    labels: o.labels !== false,
    hidden: o.hidden !== false,
    unit: o.unit || 'cm',
    color: o.color || '#14201c',
    w: o.w || 2.5,
    ppu: o.scale,
    fill: o.fill,
  });
  // centre the picture on the object's origin so moving and rotating behave like any other object
  const cx = r.box.x + r.box.w / 2,
    cy = r.box.y + r.box.h / 2;
  return r.prims.map(p => {
    const q = { ...p };
    if (q.pts) q.pts = q.pts.map(a => [a[0] - cx, a[1] - cy]);
    if (q.c) q.c = [q.c[0] - cx, q.c[1] - cy];
    if (q.p) q.p = [q.p[0] - cx, q.p[1] - cy];
    return q;
  });
}
registerPlaced('solid', { prims: solidPrims });

// Three-view engineering drawing (first-angle projection): elevation, plan below it, end view to the right.
export function threeViews(
  shape,
  dims,
  { unit = 'cm', color = '#14201c', w = 2, gap = 36, ppu = 18, dimensions = true } = {},
) {
  const front = drawSolid(shape, dims, { view: 'front', labels: false, hidden: true, color, w, ppu });
  const top = drawSolid(shape, dims, { view: 'top', labels: false, hidden: true, color, w, ppu });
  const end = drawSolid(shape, dims, { view: 'left', labels: false, hidden: true, color, w, ppu });
  const put = (r, ox, oy, name) => {
    const dx = ox - r.box.x,
      dy = oy - r.box.y;
    const ps = r.prims.map(p => ({
      ...p,
      ...(p.pts ? { pts: p.pts.map(a => [a[0] + dx, a[1] + dy]) } : {}),
      ...(p.c ? { c: [p.c[0] + dx, p.c[1] + dy] } : {}),
    }));
    ps.push({
      t: 'text',
      p: [ox + r.box.w / 2, oy + r.box.h + 16],
      s: name,
      size: 13,
      color: '#4b5b55',
      font: 'sans',
      anchor: 'middle',
      rot: 0,
    });
    return { ps, box: { x: ox, y: oy, w: r.box.w, h: r.box.h } };
  };
  const a = put(front, 0, 0, 'ELEVATION');
  const b = put(top, 0, front.box.h + gap + 20, 'PLAN');
  const c = put(end, front.box.w + gap, 0, 'END VIEW');
  const prims = [...a.ps, ...b.ps, ...c.ps];
  // projectors between views (thin dotted lines) make it read as a real drawing
  const pj = (p, q) => prims.push({ t: 'path', pts: [p, q], stroke: '#8a97a0', w: 0.8, dash: [2, 4] });
  pj([a.box.x, a.box.y + a.box.h], [b.box.x, b.box.y]);
  pj([a.box.x + a.box.w, a.box.y + a.box.h], [b.box.x + b.box.w, b.box.y]);
  pj([a.box.x + a.box.w, a.box.y], [c.box.x, c.box.y]);
  pj([a.box.x + a.box.w, a.box.y + a.box.h], [c.box.x, c.box.y + c.box.h]);
  if (dimensions) {
    const t = v => V.fmt(v / ppu, 2) + ' ' + unit;
    prims.push(
      ...dimension([a.box.x, a.box.y], [a.box.x + a.box.w, a.box.y], { off: -22, text: t(a.box.w) }),
    );
    prims.push(
      ...dimension([a.box.x, a.box.y + a.box.h], [a.box.x, a.box.y], { off: -22, text: t(a.box.h) }),
    );
    prims.push(
      ...dimension([b.box.x + b.box.w, b.box.y], [b.box.x + b.box.w, b.box.y + b.box.h], {
        off: -22,
        text: t(b.box.h),
      }),
    );
  }
  return { prims, boxes: { elevation: a.box, plan: b.box, end: c.box } };
}
