// Prims -> SVG text. The server uses it for export and the PDF/PNG fallbacks; the browser uses it for thumbnails.
import * as V from './vec.js';
import { primsOf, objectsOf, boundsOfMany, FONT_STACK, FRAME, setResolver } from './scene.js';

const esc = s =>
  String(s).replace(
    /[<>&"']/g,
    c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' })[c],
  );
const n2 = v => Math.round(v * 100) / 100;
const col = c => (typeof c === 'string' && /^(#[0-9a-fA-F]{3,8}|none|transparent)$/.test(c) ? c : '#000000');

// A smooth path through hand-drawn points: quadratic curves between midpoints (what the canvas painter does too).
export function smoothPathD(pts, closed = false) {
  if (!pts.length) return '';
  if (pts.length < 3 || closed)
    return 'M' + pts.map(p => `${n2(p[0])} ${n2(p[1])}`).join('L') + (closed ? 'Z' : '');
  let d = `M${n2(pts[0][0])} ${n2(pts[0][1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const m = V.mid(pts[i], pts[i + 1]);
    d += `Q${n2(pts[i][0])} ${n2(pts[i][1])} ${n2(m[0])} ${n2(m[1])}`;
  }
  const l = pts[pts.length - 1];
  return d + `L${n2(l[0])} ${n2(l[1])}`;
}

export function primToSvg(m, opts = {}) {
  const op = m.op != null && m.op < 1 ? ` opacity="${n2(m.op)}"` : '';
  const dash = m.dash ? ` stroke-dasharray="${m.dash.map(n2).join(' ')}"` : '';
  if (m.t === 'path') {
    if (!m.pts.length) return '';
    const stroke = m.stroke ? col(m.stroke) : 'none';
    const fill = m.fill ? col(m.fill) : 'none';
    if (m.pts.length === 1) {
      const p = m.pts[0];
      return `<circle cx="${n2(p[0])}" cy="${n2(p[1])}" r="${n2((m.w || 2) / 2)}" fill="${stroke}"${op}/>`;
    }
    const d = m.smooth
      ? smoothPathD(m.pts, m.closed)
      : 'M' + m.pts.map(p => `${n2(p[0])} ${n2(p[1])}`).join('L') + (m.closed ? 'Z' : '');
    const blend = m.hl ? ' style="mix-blend-mode:multiply"' : '';
    return `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${n2(m.w || 0)}" stroke-linecap="${m.hl ? 'butt' : 'round'}" stroke-linejoin="round"${dash}${op}${blend}/>`;
  }
  if (m.t === 'ellipse') {
    const stroke = m.stroke ? col(m.stroke) : 'none';
    const fill = m.fill ? col(m.fill) : 'none';
    const rot = m.rot ? ` transform="rotate(${n2(V.toDeg(m.rot))} ${n2(m.c[0])} ${n2(m.c[1])})"` : '';
    if (m.a0 != null && m.a1 != null && Math.abs(m.a1 - m.a0) < 2 * Math.PI - 1e-6) {
      const pt = a => `${n2(m.c[0] + m.rx * Math.cos(a))} ${n2(m.c[1] + m.ry * Math.sin(a))}`;
      const large = Math.abs(m.a1 - m.a0) > Math.PI ? 1 : 0;
      return `<path d="M${pt(m.a0)}A${n2(m.rx)} ${n2(m.ry)} 0 ${large} ${m.a1 > m.a0 ? 1 : 0} ${pt(m.a1)}" fill="none" stroke="${stroke}" stroke-width="${n2(m.w || 2)}"${dash}${op}${rot}/>`;
    }
    return `<ellipse cx="${n2(m.c[0])}" cy="${n2(m.c[1])}" rx="${n2(m.rx)}" ry="${n2(m.ry)}" fill="${fill}" stroke="${stroke}" stroke-width="${n2(m.w || 0)}"${dash}${op}${rot}/>`;
  }
  if (m.t === 'text') {
    const fam = FONT_STACK[m.font] || FONT_STACK.sans;
    const rot = m.rot ? ` transform="rotate(${n2(V.toDeg(m.rot))} ${n2(m.p[0])} ${n2(m.p[1])})"` : '';
    const attrs = `font-family="${esc(fam)}" font-size="${n2(m.size)}" text-anchor="${m.anchor || 'start'}"${m.bold ? ' font-weight="700"' : ''}${m.italic ? ' font-style="italic"' : ''}`;
    const body = `x="${n2(m.p[0])}" y="${n2(m.p[1])}" ${attrs}${op}${rot}`;
    // the halo is its own element underneath, so renderers without paint-order (PDF converters) still show the text
    const halo = m.halo
      ? `<text ${body} fill="none" stroke="${col(m.halo)}" stroke-width="${n2(m.size * 0.28)}" stroke-linejoin="round">${esc(m.s)}</text>`
      : '';
    return `${halo}<text ${body} fill="${col(m.color)}"${m.under ? ' text-decoration="underline"' : ''}>${esc(m.s)}</text>`;
  }
  if (m.t === 'img') {
    const href = opts.assetHref ? opts.assetHref(m.src) : m.src;
    if (!href)
      return `<rect x="${n2(m.p[0])}" y="${n2(m.p[1])}" width="${n2(m.w)}" height="${n2(m.h)}" fill="#eef2f0" stroke="#9aa8a2"/>`;
    const rot = m.rot ? ` transform="rotate(${n2(V.toDeg(m.rot))} ${n2(m.p[0])} ${n2(m.p[1])})"` : '';
    return `<image x="${n2(m.p[0])}" y="${n2(m.p[1])}" width="${n2(m.w)}" height="${n2(m.h)}" href="${esc(href)}"${rot}/>`;
  }
  return '';
}

export const BACKGROUNDS = {
  plain: () => '',
  grid: (w, h, c = '#dfe8e4', step = 40) => bgLines(w, h, c, step, true),
  graph: (w, h, c = '#cfe3da', step = 20) =>
    bgLines(w, h, c, step, true) + bgLines(w, h, '#a9c9bb', step * 5, true),
  lined: (w, h, c = '#cfd9e4', step = 36) => bgLines(w, h, c, step, false),
  dots: (w, h, c = '#b7c5be', step = 30) => bgDots(w, h, c, step),
  isodots: (w, h, c = '#b7c5be', step = 30) => bgIso(w, h, c, step),
};
function bgLines(x0, y0, c, step, both, box = null) {
  const b = box || { x: 0, y: 0, w: x0, h: y0 };
  let s = '';
  const sx = Math.floor(b.x / step) * step,
    sy = Math.floor(b.y / step) * step;
  for (let y = sy; y <= b.y + b.h; y += step) s += `M${b.x} ${y}H${b.x + b.w}`;
  if (both) for (let x = sx; x <= b.x + b.w; x += step) s += `M${x} ${b.y}V${b.y + b.h}`;
  return `<path d="${s}" stroke="${c}" stroke-width="1" fill="none"/>`;
}
function bgDots(w, h, c, step, box = null) {
  const b = box || { x: 0, y: 0, w, h };
  let s = '';
  for (let y = Math.floor(b.y / step) * step; y <= b.y + b.h; y += step)
    for (let x = Math.floor(b.x / step) * step; x <= b.x + b.w; x += step) s += `M${x} ${y}h0.01`;
  return `<path d="${s}" stroke="${c}" stroke-width="3" stroke-linecap="round" fill="none"/>`;
}
function bgIso(w, h, c, step, box = null) {
  const b = box || { x: 0, y: 0, w, h };
  const dy = step * 0.866;
  let s = '';
  let row = 0;
  for (let y = Math.floor(b.y / dy) * dy; y <= b.y + b.h; y += dy, row++)
    for (let x = Math.floor(b.x / step) * step + (row % 2 ? step / 2 : 0); x <= b.x + b.w; x += step)
      s += `M${n2(x)} ${n2(y)}h0.01`;
  return `<path d="${s}" stroke="${c}" stroke-width="3" stroke-linecap="round" fill="none"/>`;
}
// Background pattern limited to a box (world space), so an infinite board draws only what is in view.
export function backgroundSvg(kind, box, dark = false) {
  const c = dark
    ? { grid: '#2d4a40', graph: '#2d4a40', lined: '#2d4a40', dots: '#4a6b5e', isodots: '#4a6b5e' }
    : { grid: '#dfe8e4', graph: '#cfe3da', lined: '#cfd9e4', dots: '#b7c5be', isodots: '#b7c5be' };
  if (kind === 'grid') return bgLines(0, 0, c.grid, 40, true, box);
  if (kind === 'graph')
    return (
      bgLines(0, 0, c.graph, 20, true, box) + bgLines(0, 0, dark ? '#3d6a58' : '#a9c9bb', 100, true, box)
    );
  if (kind === 'lined') return bgLines(0, 0, c.lined, 36, false, box);
  if (kind === 'dots') return bgDots(0, 0, c.dots, 30, box);
  if (kind === 'isodots') return bgIso(0, 0, c.isodots, 30, box);
  return '';
}

export function sceneToSvg(
  scene,
  { box, background = 'plain', dark = false, pad = 24, assetHref, fit = 'frame', hideHidden = true } = {},
) {
  setResolver(id => scene.map[id] || null);
  const objs = objectsOf(scene).filter(o => !(hideHidden && o.hidden));
  let b = box;
  if (!b) {
    if (fit === 'content' && objs.length) {
      const c = boundsOfMany(objs);
      b = { x: c.x - pad, y: c.y - pad, w: c.w + 2 * pad, h: c.h + 2 * pad };
    } else b = { x: 0, y: 0, w: FRAME.w, h: FRAME.h };
  }
  const bg = dark ? '#16241f' : '#ffffff';
  const body = objs
    .map(o =>
      primsOf(o)
        .map(m => primToSvg(m, { assetHref }))
        .join(''),
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n2(b.w)}" height="${n2(b.h)}" viewBox="${n2(b.x)} ${n2(b.y)} ${n2(b.w)} ${n2(b.h)}"><rect x="${n2(b.x)}" y="${n2(b.y)}" width="${n2(b.w)}" height="${n2(b.h)}" fill="${bg}"/>${backgroundSvg(background, b, dark)}${body}</svg>`;
}

// The paper pattern as prims (for the PDF): lines or dots for the visible box only.
export function backgroundPrims(kind, box, dark = false) {
  const out = [];
  const line = (a, b, c, w = 1) => out.push({ t: 'path', pts: [a, b], stroke: c, w });
  const col = dark
    ? { grid: '#2d4a40', major: '#3d6a58', dot: '#4a6b5e' }
    : { grid: '#dfe8e4', major: '#a9c9bb', dot: '#b7c5be' };
  const lines = (step, c, both) => {
    for (let y = Math.floor(box.y / step) * step; y <= box.y + box.h; y += step)
      line([box.x, y], [box.x + box.w, y], c);
    if (both)
      for (let x = Math.floor(box.x / step) * step; x <= box.x + box.w; x += step)
        line([x, box.y], [x, box.y + box.h], c);
  };
  if (kind === 'grid') lines(40, col.grid, true);
  else if (kind === 'graph') {
    lines(20, '#cfe3da', true);
    lines(100, col.major, true);
  } else if (kind === 'lined') lines(36, '#cfd9e4', false);
  else if (kind === 'dots' || kind === 'isodots') {
    const step = 30,
      dy = kind === 'isodots' ? step * 0.866 : step;
    let row = 0;
    for (let y = Math.floor(box.y / dy) * dy; y <= box.y + box.h; y += dy, row++)
      for (
        let x = Math.floor(box.x / step) * step + (kind === 'isodots' && row % 2 ? step / 2 : 0);
        x <= box.x + box.w;
        x += step
      )
        out.push({ t: 'path', pts: [[x, y]], stroke: col.dot, w: 3 });
  }
  return out;
}
