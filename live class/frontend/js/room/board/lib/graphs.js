// The graph kind: axes, grid, function curves, plotted points, a best-fit line, roots - all drawn from a few fields,
// so a teacher types "x^2 - 4" and gets an accurate graph that stays editable.
import * as V from './vec.js';
import { registerPlaced } from './scene.js';
import { compile, sample, roots, niceStep, ExprError } from './expr.js';
import { label, INK } from './draw.js';

export const GRAPH_COLORS = ['#b3261e', '#1d5fa8', '#1e7b4a', '#8a5300', '#6a3fa0', '#1b3a4b'];
export const GRAPH_DEFAULT = {
  bw: 420,
  bh: 320,
  xmin: -6,
  xmax: 6,
  ymin: -5,
  ymax: 5,
  grid: true,
  labels: true,
};

// Least squares line through points: y = m x + c, with r (correlation).
export function bestFit(pts) {
  const n = pts.length;
  if (n < 2) return null;
  const mx = pts.reduce((s, p) => s + p[0], 0) / n,
    my = pts.reduce((s, p) => s + p[1], 0) / n;
  let sxx = 0,
    sxy = 0,
    syy = 0;
  for (const p of pts) {
    sxx += (p[0] - mx) ** 2;
    sxy += (p[0] - mx) * (p[1] - my);
    syy += (p[1] - my) ** 2;
  }
  if (sxx === 0) return null;
  const m = sxy / sxx;
  return { m, c: my - m * mx, r: syy ? sxy / Math.sqrt(sxx * syy) : 1 };
}
// Checks a function list; returns per-line errors so the editor can point at the broken one.
export function checkFunctions(fns) {
  return fns.map(s => {
    try {
      compile(s);
      return null;
    } catch (e) {
      return e instanceof ExprError ? e.message : 'Cannot read this formula';
    }
  });
}
export function graphPrims(o) {
  const W = o.bw || GRAPH_DEFAULT.bw,
    H = o.bh || GRAPH_DEFAULT.bh;
  let {
    xmin = GRAPH_DEFAULT.xmin,
    xmax = GRAPH_DEFAULT.xmax,
    ymin = GRAPH_DEFAULT.ymin,
    ymax = GRAPH_DEFAULT.ymax,
  } = o;
  if (!(xmax > xmin)) xmax = xmin + 1;
  if (!(ymax > ymin)) ymax = ymin + 1;
  const sx = W / (xmax - xmin),
    sy = H / (ymax - ymin);
  const px = x => (x - xmin) * sx - W / 2,
    py = y => H / 2 - (y - ymin) * sy;
  const out = [];
  const stepX = niceStep(xmax - xmin, W / 55),
    stepY = niceStep(ymax - ymin, H / 45);
  out.push({
    t: 'path',
    pts: [
      [-W / 2, -H / 2],
      [W / 2, -H / 2],
      [W / 2, H / 2],
      [-W / 2, H / 2],
    ],
    closed: true,
    stroke: '#9aa8a2',
    w: 1,
    fill: '#ffffff',
  });
  if (o.grid !== false) {
    for (let x = Math.ceil(xmin / stepX) * stepX; x <= xmax + 1e-9; x += stepX)
      out.push({
        t: 'path',
        pts: [
          [px(x), -H / 2],
          [px(x), H / 2],
        ],
        stroke: '#e3ebe7',
        w: 1,
      });
    for (let y = Math.ceil(ymin / stepY) * stepY; y <= ymax + 1e-9; y += stepY)
      out.push({
        t: 'path',
        pts: [
          [-W / 2, py(y)],
          [W / 2, py(y)],
        ],
        stroke: '#e3ebe7',
        w: 1,
      });
  }
  const ax = xmin <= 0 && xmax >= 0 ? px(0) : null,
    ay = ymin <= 0 && ymax >= 0 ? py(0) : null;
  if (ay !== null)
    out.push(
      {
        t: 'path',
        pts: [
          [-W / 2, ay],
          [W / 2 - 2, ay],
        ],
        stroke: INK,
        w: 1.6,
      },
      {
        t: 'path',
        pts: [
          [W / 2 - 9, ay - 4],
          [W / 2 - 1, ay],
          [W / 2 - 9, ay + 4],
        ],
        stroke: INK,
        w: 1.6,
      },
    );
  if (ax !== null)
    out.push(
      {
        t: 'path',
        pts: [
          [ax, H / 2],
          [ax, -H / 2 + 2],
        ],
        stroke: INK,
        w: 1.6,
      },
      {
        t: 'path',
        pts: [
          [ax - 4, -H / 2 + 9],
          [ax, -H / 2 + 1],
          [ax + 4, -H / 2 + 9],
        ],
        stroke: INK,
        w: 1.6,
      },
    );
  if (o.labels !== false) {
    for (let x = Math.ceil(xmin / stepX) * stepX; x <= xmax + 1e-9; x += stepX) {
      if (Math.abs(x) < stepX / 1e3) continue;
      const yy = ay ?? H / 2;
      out.push(
        {
          t: 'path',
          pts: [
            [px(x), yy - 3],
            [px(x), yy + 3],
          ],
          stroke: INK,
          w: 1,
        },
        label([px(x), Math.min(H / 2 - 4, yy + 16)], V.fmt(x, 3), {
          size: 11,
          color: '#33413b',
          bold: false,
        }),
      );
    }
    for (let y = Math.ceil(ymin / stepY) * stepY; y <= ymax + 1e-9; y += stepY) {
      if (Math.abs(y) < stepY / 1e3) continue;
      const xx = ax ?? -W / 2;
      out.push(
        {
          t: 'path',
          pts: [
            [xx - 3, py(y)],
            [xx + 3, py(y)],
          ],
          stroke: INK,
          w: 1,
        },
        label([Math.max(-W / 2 + 14, xx - 7), py(y) + 4], V.fmt(y, 3), {
          size: 11,
          color: '#33413b',
          bold: false,
          anchor: 'end',
        }),
      );
    }
    out.push(
      label([W / 2 - 8, (ay ?? H / 2) - 8], 'x', { size: 13, color: INK, bold: true, anchor: 'end' }),
      label([(ax ?? -W / 2) + 10, -H / 2 + 14], 'y', { size: 13, color: INK, bold: true, anchor: 'start' }),
    );
  }
  const colors = o.colors?.length ? o.colors : GRAPH_COLORS;
  const clipY = v => V.clamp(v, -H / 2 - 4, H / 2 + 4);
  (o.fns || []).forEach((src, i) => {
    let fn;
    try {
      fn = compile(src);
    } catch {
      return;
    }
    const c = colors[i % colors.length];
    for (const run of sample(fn, xmin, xmax, Math.round(W * 1.2), ymin, ymax)) {
      // cut the run where it leaves the frame so curves do not spill over the border
      let seg = [];
      for (const [x, y] of run) {
        const q = [px(x), py(y)];
        if (q[1] < -H / 2 - 2 || q[1] > H / 2 + 2) {
          if (seg.length > 1) out.push({ t: 'path', pts: seg, stroke: c, w: 2.4, smooth: false });
          seg = [];
        } else seg.push([q[0], clipY(q[1])]);
      }
      if (seg.length > 1) out.push({ t: 'path', pts: seg, stroke: c, w: 2.4, smooth: false });
    }
    if (o.labels !== false)
      out.push(
        label(
          [-W / 2 + 8, -H / 2 + 16 + i * 17],
          `y = ${String(src).replace(/^\s*(y|f\(x\))\s*=\s*/i, '')}`,
          { size: 12, color: c, anchor: 'start' },
        ),
      );
    if (
      o.line === 'roots' ||
      String(o.line || '')
        .split(',')
        .includes(String(i))
    ) {
      for (const r of roots(fn, xmin, xmax))
        out.push(
          { t: 'ellipse', c: [px(r), py(0)], rx: 4.5, ry: 4.5, rot: 0, stroke: c, w: 1.6, fill: '#ffffff' },
          label([px(r), py(0) - 9], V.fmt(r, 2), { size: 11, color: c }),
        );
    }
  });
  for (const p of o.pts || [])
    out.push({
      t: 'ellipse',
      c: [px(p[0]), py(p[1])],
      rx: 4,
      ry: 4,
      rot: 0,
      stroke: '#14201c',
      w: 1.2,
      fill: '#1d5fa8',
    });
  if (o.line === 'fit' && (o.pts || []).length > 1) {
    const f = bestFit(o.pts);
    if (f) {
      const a = [xmin, f.m * xmin + f.c],
        b = [xmax, f.m * xmax + f.c];
      out.push({
        t: 'path',
        pts: [
          [px(a[0]), py(a[1])],
          [px(b[0]), py(b[1])],
        ],
        stroke: '#b3261e',
        w: 2,
        dash: [8, 5],
      });
      out.push(
        label(
          [W / 2 - 8, -H / 2 + 16],
          `y = ${V.fmt(f.m, 3)}x ${f.c < 0 ? '−' : '+'} ${V.fmt(Math.abs(f.c), 3)}   (r = ${V.fmt(f.r, 3)})`,
          { size: 12, color: '#b3261e', anchor: 'end' },
        ),
      );
    }
  }
  if (o.title) out.push(label([0, -H / 2 - 10], o.title, { size: 15, color: INK }));
  return out;
}
registerPlaced('graph', { prims: graphPrims });
