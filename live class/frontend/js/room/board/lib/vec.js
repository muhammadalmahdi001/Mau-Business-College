// Board geometry core. Pure functions, no DOM: used by the browser board, the server (export, solvers) and the unit tests.
// A point is [x, y]. All angles are in radians unless the name ends in Deg.
export const EPS = 1e-9;
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const toDeg = r => (r * 180) / Math.PI;
export const toRad = d => (d * Math.PI) / 180;
export const add = (a, b) => [a[0] + b[0], a[1] + b[1]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
export const mul = (a, k) => [a[0] * k, a[1] * k];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
export const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
export const len = a => Math.hypot(a[0], a[1]);
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const mid = (a, b) => lerp(a, b, 0.5);
export const unit = a => {
  const l = len(a);
  return l < EPS ? [0, 0] : [a[0] / l, a[1] / l];
};
export const perp = a => [-a[1], a[0]];
export const rotate = (p, ang, c = [0, 0]) => {
  const s = Math.sin(ang),
    k = Math.cos(ang),
    x = p[0] - c[0],
    y = p[1] - c[1];
  return [c[0] + x * k - y * s, c[1] + x * s + y * k];
};
export const angleOf = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
// Smallest angle between two directions, 0..PI.
export const angleBetween = (u, v) => {
  const l = len(u) * len(v);
  return l < EPS ? 0 : Math.acos(clamp(dot(u, v) / l, -1, 1));
};
export const normAngle = a => {
  let r = a % (2 * Math.PI);
  if (r < 0) r += 2 * Math.PI;
  return r;
};

export function bbox(pts) {
  if (!pts.length) return { x: 0, y: 0, w: 0, h: 0, x2: 0, y2: 0 };
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  for (const p of pts) {
    if (p[0] < x1) x1 = p[0];
    if (p[0] > x2) x2 = p[0];
    if (p[1] < y1) y1 = p[1];
    if (p[1] > y2) y2 = p[1];
  }
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1, x2, y2 };
}
export const unionBox = (a, b) => {
  if (!a) return b;
  if (!b) return a;
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y),
    x2 = Math.max(a.x2, b.x2),
    y2 = Math.max(a.y2, b.y2);
  return { x, y, w: x2 - x, h: y2 - y, x2, y2 };
};
export const boxContains = (b, p, pad = 0) =>
  p[0] >= b.x - pad && p[0] <= b.x2 + pad && p[1] >= b.y - pad && p[1] <= b.y2 + pad;
export const boxesOverlap = (a, b) => a.x <= b.x2 && b.x <= a.x2 && a.y <= b.y2 && b.y <= a.y2;
export const boxInside = (inner, outer) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x2 <= outer.x2 && inner.y2 <= outer.y2;
export const boxCentre = b => [b.x + b.w / 2, b.y + b.h / 2];

// Distance from point p to segment ab, and the parameter t (0..1) of the closest point.
export function segDist(p, a, b) {
  const ab = sub(b, a),
    l2 = dot(ab, ab);
  if (l2 < EPS) return { d: dist(p, a), t: 0, q: a };
  const t = clamp(dot(sub(p, a), ab) / l2, 0, 1);
  const q = [a[0] + ab[0] * t, a[1] + ab[1] * t];
  return { d: dist(p, q), t, q };
}
// Intersection of two segments; null when parallel or apart.
export function segIntersect(a, b, c, d) {
  const r = sub(b, a),
    s = sub(d, c),
    den = cross(r, s);
  if (Math.abs(den) < EPS) return null;
  const t = cross(sub(c, a), s) / den,
    u = cross(sub(c, a), r) / den;
  if (t < -EPS || t > 1 + EPS || u < -EPS || u > 1 + EPS) return null;
  return { t, u, p: [a[0] + r[0] * t, a[1] + r[1] * t] };
}
// Intersection of two infinite lines through (a,b) and (c,d).
export function lineIntersect(a, b, c, d) {
  const r = sub(b, a),
    s = sub(d, c),
    den = cross(r, s);
  if (Math.abs(den) < EPS) return null;
  const t = cross(sub(c, a), s) / den;
  return [a[0] + r[0] * t, a[1] + r[1] * t];
}
export function polygonArea(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) s += cross(pts[i], pts[(i + 1) % pts.length]);
  return s / 2;
}
export function polygonCentroid(pts) {
  const A = polygonArea(pts);
  if (Math.abs(A) < EPS)
    return pts.length
      ? [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length]
      : [0, 0];
  let cx = 0,
    cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i],
      q = pts[(i + 1) % pts.length],
      f = cross(p, q);
    cx += (p[0] + q[0]) * f;
    cy += (p[1] + q[1]) * f;
  }
  return [cx / (6 * A), cy / (6 * A)];
}
export function pointInPolygon(p, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i],
      b = pts[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0])
      inside = !inside;
  }
  return inside;
}
export function convexHull(points) {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const half = list => {
    const h = [];
    for (const p of list) {
      while (h.length >= 2 && cross(sub(h[h.length - 1], h[h.length - 2]), sub(p, h[h.length - 2])) <= 0)
        h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...half(pts), ...half([...pts].reverse())];
}
export const pathLength = pts => {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]);
  return s;
};

// Ramer-Douglas-Peucker simplification (iterative, no recursion limit problems on long strokes).
export function rdp(pts, eps) {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [s, e] = stack.pop();
    let md = 0,
      mi = -1;
    for (let i = s + 1; i < e; i++) {
      const d = segDist(pts[i], pts[s], pts[e]).d;
      if (d > md) {
        md = d;
        mi = i;
      }
    }
    if (mi >= 0 && md > eps) {
      keep[mi] = 1;
      stack.push([s, mi], [mi, e]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}
// Evenly spaced resampling along a path.
export function resample(pts, n) {
  if (pts.length < 2 || n < 2) return pts.slice();
  const total = pathLength(pts);
  if (total < EPS) return Array.from({ length: n }, () => pts[0]);
  const step = total / (n - 1),
    out = [pts[0]];
  let acc = 0,
    prev = pts[0];
  for (let i = 1; i < pts.length; i++) {
    let cur = pts[i],
      d = dist(prev, cur);
    while (acc + d >= step && out.length < n - 1) {
      const t = (step - acc) / d;
      const q = lerp(prev, cur, t);
      out.push(q);
      prev = q;
      d = dist(prev, cur);
      acc = 0;
    }
    acc += d;
    prev = cur;
  }
  while (out.length < n) out.push(pts[pts.length - 1]);
  return out;
}
// Chaikin corner cutting: smooths a jittery hand stroke while keeping its end points.
export function chaikin(pts, rounds = 2) {
  let p = pts;
  for (let r = 0; r < rounds && p.length > 2; r++) {
    const q = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      q.push(lerp(p[i], p[i + 1], 0.25), lerp(p[i], p[i + 1], 0.75));
    }
    q.push(p[p.length - 1]);
    p = q;
  }
  return p;
}
// Moving-average stabiliser used live while the pen moves; `k` 0 (none) .. 1 (heavy).
export function stabilise(prev, next, k) {
  if (!prev) return next;
  return [prev[0] + (next[0] - prev[0]) * (1 - k), prev[1] + (next[1] - prev[1]) * (1 - k)];
}

// Best-fit line by total least squares. Returns point, direction and RMS distance error.
export function fitLine(pts) {
  const n = pts.length;
  const cx = pts.reduce((s, p) => s + p[0], 0) / n,
    cy = pts.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0,
    syy = 0,
    sxy = 0;
  for (const p of pts) {
    const dx = p[0] - cx,
      dy = p[1] - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy),
    d = [Math.cos(th), Math.sin(th)];
  let e = 0;
  for (const p of pts) {
    const dx = p[0] - cx,
      dy = p[1] - cy;
    const off = dx * -d[1] + dy * d[0];
    e += off * off;
  }
  return { c: [cx, cy], d, rms: Math.sqrt(e / n) };
}
// Algebraic (Kasa) circle fit. Returns centre, radius and RMS radial error.
export function fitCircle(pts) {
  const n = pts.length;
  if (n < 3) return null;
  const mx = pts.reduce((s, p) => s + p[0], 0) / n,
    my = pts.reduce((s, p) => s + p[1], 0) / n;
  let suu = 0,
    svv = 0,
    suv = 0,
    suuu = 0,
    svvv = 0,
    suvv = 0,
    svuu = 0;
  for (const p of pts) {
    const u = p[0] - mx,
      v = p[1] - my;
    suu += u * u;
    svv += v * v;
    suv += u * v;
    suuu += u * u * u;
    svvv += v * v * v;
    suvv += u * v * v;
    svuu += v * u * u;
  }
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < EPS) return null;
  const a = (suuu + suvv) / 2,
    b = (svvv + svuu) / 2;
  const uc = (a * svv - b * suv) / det,
    vc = (b * suu - a * suv) / det;
  const c = [uc + mx, vc + my];
  const r = Math.sqrt(uc * uc + vc * vc + (suu + svv) / n);
  let e = 0;
  for (const p of pts) e += (dist(p, c) - r) ** 2;
  return { c, r, rms: Math.sqrt(e / n) };
}
// Ellipse by principal axes of the point cloud (good enough for hand-drawn ovals): centre, radii, rotation, error.
export function fitEllipse(pts) {
  const n = pts.length;
  if (n < 5) return null;
  const cx = pts.reduce((s, p) => s + p[0], 0) / n,
    cy = pts.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0,
    syy = 0,
    sxy = 0;
  for (const p of pts) {
    const dx = p[0] - cx,
      dy = p[1] - cy;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const co = Math.cos(th),
    si = Math.sin(th);
  let a = 0,
    b = 0;
  for (const p of pts) {
    const dx = p[0] - cx,
      dy = p[1] - cy;
    a = Math.max(a, Math.abs(dx * co + dy * si));
    b = Math.max(b, Math.abs(-dx * si + dy * co));
  }
  if (a < EPS || b < EPS) return null;
  let e = 0;
  for (const p of pts) {
    const dx = p[0] - cx,
      dy = p[1] - cy;
    const u = (dx * co + dy * si) / a,
      v = (-dx * si + dy * co) / b;
    e += (Math.hypot(u, v) - 1) ** 2;
  }
  return { c: [cx, cy], rx: a, ry: b, rot: th, rms: Math.sqrt(e / n) };
}

// Snapping helpers.
export const snapTo = (v, step) => (step > 0 ? Math.round(v / step) * step : v);
export function snapAngle(from, to, stepDeg = 15) {
  const d = dist(from, to);
  if (d < EPS) return to;
  const st = toRad(stepDeg),
    a = Math.round(angleOf(from, to) / st) * st;
  return [from[0] + Math.cos(a) * d, from[1] + Math.sin(a) * d];
}
// Closest candidate within `radius`; candidates are points, returns the point or null.
export function nearestPoint(p, cands, radius) {
  let best = null,
    bd = radius;
  for (const c of cands) {
    const d = dist(p, c);
    if (d <= bd) {
      bd = d;
      best = c;
    }
  }
  return best;
}
// Number formatting for dimension labels: no trailing zeros, no "-0".
export function fmt(n, dp = 2) {
  if (!Number.isFinite(n)) return '?';
  const s = (Math.round(n * 10 ** dp) / 10 ** dp).toFixed(dp).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
}
// Affine transforms as [a,b,c,d,e,f] (SVG matrix order).
export const IDENT = [1, 0, 0, 1, 0, 0];
export const applyM = (m, p) => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
export const mulM = (m, n) => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
export const invM = m => {
  const det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < EPS) return IDENT.slice();
  return [
    m[3] / det,
    -m[1] / det,
    -m[2] / det,
    m[0] / det,
    (m[2] * m[5] - m[3] * m[4]) / det,
    (m[1] * m[4] - m[0] * m[5]) / det,
  ];
};
export const rotM = (ang, c = [0, 0]) => {
  const s = Math.sin(ang),
    k = Math.cos(ang);
  return [k, s, -s, k, c[0] - c[0] * k + c[1] * s, c[1] - c[0] * s - c[1] * k];
};
export const scaleM = (sx, sy, c = [0, 0]) => [sx, 0, 0, sy, c[0] - c[0] * sx, c[1] - c[1] * sy];
export const moveM = (dx, dy) => [1, 0, 0, 1, dx, dy];
