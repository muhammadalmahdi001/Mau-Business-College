// Drawing helpers that return prims: dimension lines with arrows, angle arcs, right-angle marks, tick marks, haloed labels.
import * as V from './vec.js';

export const INK = '#14201c';
export const DIM_BLUE = '#1d5fa8';

export const label = (
  p,
  s,
  {
    size = 14,
    color = DIM_BLUE,
    bold = true,
    anchor = 'middle',
    rot = 0,
    halo = '#ffffff',
    font = 'sans',
  } = {},
) => ({ t: 'text', p, s: String(s), size, color, font, bold, anchor, rot, halo });

export function arrowHead(tip, dir, size = 9, color = DIM_BLUE) {
  const u = V.unit(dir),
    n = V.perp(u);
  const base = V.sub(tip, V.mul(u, size));
  return {
    t: 'path',
    pts: [tip, V.add(base, V.mul(n, size * 0.32)), V.sub(base, V.mul(n, size * 0.32))],
    closed: true,
    fill: color,
    stroke: color,
    w: 0.5,
  };
}
// A dimension: extension lines, a line with arrow heads at both ends, and the text above the line (always readable, never upside down).
export function dimension(a, b, { off = 26, text = '', size = 14, color = DIM_BLUE, w = 1.2 } = {}) {
  const d = V.sub(b, a);
  const L = V.len(d);
  if (L < 1) return [];
  const u = V.unit(d),
    n = V.perp(u);
  const a2 = V.add(a, V.mul(n, off)),
    b2 = V.add(b, V.mul(n, off));
  const ext = 6 * Math.sign(off || 1);
  const out = [
    {
      t: 'path',
      pts: [V.add(a, V.mul(n, Math.sign(off || 1) * 4)), V.add(a2, V.mul(n, ext))],
      stroke: color,
      w: 0.9,
    },
    {
      t: 'path',
      pts: [V.add(b, V.mul(n, Math.sign(off || 1) * 4)), V.add(b2, V.mul(n, ext))],
      stroke: color,
      w: 0.9,
    },
    { t: 'path', pts: [a2, b2], stroke: color, w },
    arrowHead(a2, V.mul(u, -1), 9, color),
    arrowHead(b2, u, 9, color),
  ];
  if (text) {
    let ang = Math.atan2(u[1], u[0]);
    if (ang > Math.PI / 2 + 1e-9 || ang < -Math.PI / 2 - 1e-9) ang += Math.PI;
    const c = V.mid(a2, b2);
    const up = V.perp(V.unit([Math.cos(ang), Math.sin(ang)]));
    const tp = V.sub(c, V.mul(up, 6));
    out.push(label(tp, text, { size, color, rot: ang }));
  }
  return out;
}
export function rightAngleMark(corner, u, v, s = 9, color = INK) {
  const a = V.add(corner, V.mul(V.unit(u), s)),
    c = V.add(corner, V.mul(V.unit(v), s)),
    b = V.add(a, V.mul(V.unit(v), s));
  return { t: 'path', pts: [a, b, c], stroke: color, w: 1.1 };
}
// Arc showing the angle at vertex `at` from direction p1 to direction p2 (the smaller angle), with a label inside.
export function angleArc(at, p1, p2, { r = 26, text = '', color = DIM_BLUE, size = 13, w = 1.3 } = {}) {
  const a1 = V.angleOf(at, p1),
    a2 = V.angleOf(at, p2);
  let d = V.normAngle(a2 - a1);
  let start = a1;
  if (d > Math.PI) {
    d = 2 * Math.PI - d;
    start = a2;
  }
  const pts = [];
  const n = Math.max(6, Math.ceil(d / 0.12));
  for (let i = 0; i <= n; i++) {
    const t = start + (d * i) / n;
    pts.push([at[0] + r * Math.cos(t), at[1] + r * Math.sin(t)]);
  }
  const out = [{ t: 'path', pts, stroke: color, w }];
  if (text) {
    const mid = start + d / 2,
      rr = r + 14 + text.length * 2.2;
    out.push(
      label([at[0] + rr * Math.cos(mid), at[1] + rr * Math.sin(mid) + size * 0.35], text, { size, color }),
    );
  }
  return out;
}
// Equal-length marks across an edge: one, two or three small ticks.
export function tickMarks(a, b, count = 1, color = INK) {
  const u = V.unit(V.sub(b, a)),
    n = V.perp(u),
    m = V.mid(a, b);
  const out = [];
  for (let i = 0; i < count; i++) {
    const c = V.add(m, V.mul(u, (i - (count - 1) / 2) * 5));
    out.push({ t: 'path', pts: [V.add(c, V.mul(n, 5)), V.sub(c, V.mul(n, 5))], stroke: color, w: 1.4 });
  }
  return out;
}
// Parallel marks (chevrons) on an edge.
export function parallelMarks(a, b, count = 1, color = INK) {
  const u = V.unit(V.sub(b, a)),
    n = V.perp(u),
    m = V.mid(a, b);
  const out = [];
  for (let i = 0; i < count; i++) {
    const c = V.add(m, V.mul(u, (i - (count - 1) / 2) * 6));
    out.push({
      t: 'path',
      pts: [V.add(c, V.add(V.mul(n, 5), V.mul(u, -4))), c, V.add(c, V.add(V.mul(n, -5), V.mul(u, -4)))],
      stroke: color,
      w: 1.3,
    });
  }
  return out;
}
export const dashed = (pts, w = 1.5, color = INK) => ({
  t: 'path',
  pts,
  stroke: color,
  w,
  dash: [w * 3, w * 2.5],
  op: 0.8,
});
export const polyline = (pts, { closed = false, color = INK, w = 2.5, fill = null, dash = null } = {}) => ({
  t: 'path',
  pts,
  closed,
  stroke: color,
  w,
  fill,
  dash,
});
