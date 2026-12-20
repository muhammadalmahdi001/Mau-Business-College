// Board scene model. The board is an append-only log of operations; the scene is what the log adds up to.
// Objects live in an unbounded world (units: board pixels, 960 x 540 is one "frame"). Every kind can be drawn by
// turning it into drawing primitives (prims), and both the browser and the server use the same prims for display,
// hit-testing, bounds and export, so what the teacher sees is what a learner sees and what the PDF contains.
import * as V from './vec.js';

export const WORLD_LIMIT = 100000; // coordinates beyond this are refused
export const FRAME = { w: 960, h: 540 };
export const MAX_PTS = 2400;

// ---------------------------------------------------------------- kind registry
// A kind implements: prims(o) -> primitives in world space. Generated kinds (solid, plane, graph, ...) register from
// their own library; the registry lets scene.js stay free of them.
const KINDS = Object.create(null);
export function registerKind(kind, impl) {
  KINDS[kind] = impl;
}
export const kindImpl = k => KINDS[k] || null;
export const knownKinds = () => Object.keys(KINDS);

// ---------------------------------------------------------------- text layout estimate (same on every machine)
const NARROW = new Set("iljtfI.,:;'|!()[]{} ".split(''));
const WIDE = new Set('mwMW@%'.split(''));
export function textWidth(s, size, bold = false) {
  let w = 0;
  for (const ch of String(s))
    w += NARROW.has(ch)
      ? 0.3
      : WIDE.has(ch)
        ? 0.86
        : ch >= 'A' && ch <= 'Z'
          ? 0.64
          : ch.charCodeAt(0) > 0x2e80
            ? 1
            : 0.52;
  return w * size * (bold ? 1.06 : 1);
}
export function wrapText(text, maxW, size, bold = false) {
  const out = [];
  for (const para of String(text).split('\n')) {
    if (!maxW) {
      out.push(para);
      continue;
    }
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      if (!word) continue;
      if (line && textWidth(line + word, size, bold) > maxW && word.trim()) {
        out.push(line.trimEnd());
        line = word.trimStart();
      } else line += word;
      while (textWidth(line, size, bold) > maxW && line.length > 1) {
        let k = line.length - 1;
        while (k > 1 && textWidth(line.slice(0, k), size, bold) > maxW) k--;
        out.push(line.slice(0, k));
        line = line.slice(k);
      }
    }
    out.push(line.trimEnd());
  }
  return out;
}

// ---------------------------------------------------------------- sanitising: the one gate every object passes
const COLOR = /^(#[0-9a-fA-F]{3,8}|none|transparent)$/;
const num = (v, lo = -WORLD_LIMIT, hi = WORLD_LIMIT) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new SceneError('number_out_of_range');
  return n;
};
export class SceneError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}
const T = {
  n: (v, a) => num(v, ...(a || [])),
  i: (v, a) => Math.round(num(v, ...(a || []))),
  s: (v, a) => {
    if (typeof v !== 'string') throw new SceneError('string_expected');
    if (v.length > (a?.[0] ?? 300)) throw new SceneError('text_too_long');
    return v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
  },
  e: (v, a) => {
    if (!a.includes(v)) throw new SceneError('value_not_allowed');
    return v;
  },
  c: v => {
    if (typeof v !== 'string' || !COLOR.test(v)) throw new SceneError('colour_invalid');
    return v;
  },
  b: v => !!v,
  pts: (v, a) => {
    if (!Array.isArray(v) || v.length > (a?.[0] ?? MAX_PTS)) throw new SceneError('too_many_points');
    return v.map(p => {
      if (!Array.isArray(p) || p.length < 2) throw new SceneError('point_invalid');
      const q = [Math.round(num(p[0]) * 100) / 100, Math.round(num(p[1]) * 100) / 100];
      if (p.length > 2 && p[2] != null) q.push(Math.round(num(p[2], 0, 1) * 100) / 100);
      return q;
    });
  },
  ns: (v, a) => {
    if (!Array.isArray(v) || v.length > (a?.[0] ?? 12)) throw new SceneError('list_invalid');
    return v.map(x => num(x));
  },
  ss: (v, a) => {
    if (!Array.isArray(v) || v.length > (a?.[0] ?? 12)) throw new SceneError('list_invalid');
    return v.map(x => T.s(x, [a?.[1] ?? 200]));
  },
  // a flat object of small numbers/strings, for dimension sets and options
  kv: (v, a) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new SceneError('object_expected');
    const out = {};
    const keys = Object.keys(v);
    if (keys.length > (a?.[0] ?? 24)) throw new SceneError('too_many_fields');
    for (const k of keys) {
      if (!/^[a-zA-Z_][\w]{0,23}$/.test(k)) throw new SceneError('field_name_invalid');
      const x = v[k];
      if (typeof x === 'number') out[k] = num(x);
      else if (typeof x === 'string') out[k] = T.s(x, [120]);
      else if (typeof x === 'boolean') out[k] = x;
      else if (x == null) continue;
      else throw new SceneError('field_value_invalid');
    }
    return out;
  },
};
// Common placement and style fields every kind may carry.
const COMMON = {
  id: ['s', [40]],
  k: ['s', [16]],
  by: ['s', [40]],
  g: ['s', [40]],
  lock: ['b'],
  x: ['n'],
  y: ['n'],
  sc: ['n', [0.05, 50]],
  rot: ['n', [-20, 20]],
  op: ['n', [0.05, 1]],
  ts: ['n', [0, 1e15]],
  note: ['s', [200]],
};
const STYLE = { color: ['c'], fill: ['c'], w: ['n', [0.5, 60]], dash: ['e', ['', 'dash', 'dot']] };
export const SCHEMA = {
  stroke: { ...STYLE, pts: ['pts'], hl: ['b'], smooth: ['b'], vw: ['b'] },
  line: {
    ...STYLE,
    x1: ['n'],
    y1: ['n'],
    x2: ['n'],
    y2: ['n'],
    head: ['e', ['none', 'end', 'both']],
    from: ['s', [60]],
    to: ['s', [60]],
  },
  rect: { ...STYLE, x1: ['n'], y1: ['n'], x2: ['n'], y2: ['n'], r: ['n', [0, 500]] },
  ellipse: {
    ...STYLE,
    cx: ['n'],
    cy: ['n'],
    rx: ['n', [0, 50000]],
    ry: ['n', [0, 50000]],
    a0: ['n', [-20, 20]],
    a1: ['n', [-20, 20]],
  },
  poly: { ...STYLE, pts: ['pts', [400]], closed: ['b'] },
  text: {
    color: ['c'],
    size: ['n', [6, 400]],
    font: ['e', ['sans', 'serif', 'mono', 'hand']],
    bold: ['b'],
    italic: ['b'],
    under: ['b'],
    align: ['e', ['start', 'middle', 'end']],
    text: ['s', [4000]],
    bw: ['n', [0, 4000]],
    bullet: ['b'],
    bg: ['c'],
  },
  sticky: {
    text: ['s', [600]],
    bw: ['n', [60, 600]],
    bh: ['n', [60, 600]],
    fill: ['c'],
    color: ['c'],
    size: ['n', [8, 60]],
    hidden: ['b'],
    state: ['e', ['approved', 'pending']],
  },
  image: { asset: ['s', [60]], bw: ['n', [8, 6000]], bh: ['n', [8, 6000]], alt: ['s', [200]] },
  symbol: { sym: ['s', [40]], color: ['c'], w: ['n', [0.5, 20]], label: ['s', [60]], size: ['n', [10, 600]] },
  eq: { src: ['s', [600]], size: ['n', [8, 300]], color: ['c'], bg: ['c'] },
  solid: {
    shape: ['s', [24]],
    dims: ['kv'],
    view: ['e', ['oblique', 'iso', 'front', 'top', 'side', 'three']],
    color: ['c'],
    w: ['n', [0.5, 12]],
    labels: ['b'],
    hidden: ['b'],
    unit: ['s', [8]],
    scale: ['n', [0.0001, 1e6]],
    fill: ['c'],
    units: ['b'],
  },
  plane: {
    shape: ['s', [24]],
    dims: ['kv'],
    color: ['c'],
    w: ['n', [0.5, 12]],
    labels: ['b'],
    unit: ['s', [8]],
    scale: ['n', [0.0001, 1e6]],
    fill: ['c'],
    marks: ['b'],
    rotd: ['n', [-360, 360]],
  },
  graph: {
    bw: ['n', [100, 3000]],
    bh: ['n', [100, 2400]],
    fns: ['ss', [8, 160]],
    xmin: ['n'],
    xmax: ['n'],
    ymin: ['n'],
    ymax: ['n'],
    grid: ['b'],
    colors: ['ss', [8, 12]],
    pts: ['pts', [60]],
    labels: ['b'],
    title: ['s', [80]],
    line: ['s', [160]],
  },
  table: {
    rows: ['i', [1, 30]],
    cols: ['i', [1, 12]],
    cells: ['ss', [360, 120]],
    cw: ['n', [30, 600]],
    rh: ['n', [20, 200]],
    head: ['b'],
    color: ['c'],
    fill: ['c'],
    size: ['n', [8, 60]],
  },
  chart: {
    type: ['e', ['bar', 'pie', 'line']],
    labels: ['ss', [24, 40]],
    values: ['ns', [24]],
    title: ['s', [80]],
    bw: ['n', [120, 1500]],
    bh: ['n', [100, 1200]],
    color: ['c'],
    unit: ['s', [10]],
  },
  timer: {
    ends: ['n', [0, 1e15]],
    total: ['n', [1, 86400]],
    label: ['s', [60]],
    paused: ['b'],
    left: ['n', [0, 86400]],
    size: ['n', [20, 300]],
    mode: ['e', ['down', 'up']],
    started: ['n', [0, 1e15]],
  },
  ruler: { len: ['n', [50, 4000]], unit: ['e', ['cm', 'mm', 'in', 'px']], ppu: ['n', [1, 400]] },
  protractor: { r: ['n', [40, 600]] },
  setsq: { size: ['n', [60, 800]], deg: ['e', ['45', '30']] },
  dim: {
    x1: ['n'],
    y1: ['n'],
    x2: ['n'],
    y2: ['n'],
    off: ['n', [-1000, 1000]],
    text: ['s', [40]],
    color: ['c'],
    unit: ['s', [8]],
    scale: ['n', [0.0001, 1e6]],
  },
  mind: {
    text: ['s', [200]],
    parent: ['s', [60]],
    color: ['c'],
    bw: ['n', [40, 600]],
    bh: ['n', [24, 300]],
    size: ['n', [8, 60]],
    shape: ['e', ['pill', 'box', 'ellipse']],
  },
  code: {
    text: ['s', [4000]],
    lang: ['s', [16]],
    size: ['n', [8, 60]],
    bw: ['n', [100, 2000]],
    fill: ['c'],
    color: ['c'],
  },
  lines: { n: ['i', [1, 60]], gap: ['n', [10, 120]], bw: ['n', [100, 4000]], color: ['c'] },
};
for (const k of Object.keys(SCHEMA)) SCHEMA[k] = { ...COMMON, ...SCHEMA[k] };
export const isKind = k => !!SCHEMA[k];

export function cleanObject(o) {
  if (!o || typeof o !== 'object') throw new SceneError('object_invalid');
  const schema = SCHEMA[o.k];
  if (!schema) throw new SceneError('kind_unknown');
  const out = {};
  for (const [f, v] of Object.entries(o)) {
    const spec = schema[f];
    if (!spec) continue; // unknown fields are dropped, never stored
    if (v === undefined || v === null) continue;
    out[f] = T[spec[0]](v, spec[1]);
  }
  if (!out.id || !/^[\w.:-]{1,40}$/.test(out.id)) throw new SceneError('id_invalid');
  if (o.k === 'stroke' && (!out.pts || out.pts.length < 1)) throw new SceneError('stroke_empty');
  if (o.k === 'poly' && (!out.pts || out.pts.length < 2)) throw new SceneError('poly_empty');
  return out;
}

// ---------------------------------------------------------------- legacy operations (pre-L4 boards) become objects
export function legacyToObject(op) {
  const base = { id: 'o' + op.v, by: op.by, color: op.color, w: op.w };
  switch (op.t) {
    case 'stroke':
      return { ...base, k: 'stroke', pts: op.pts };
    case 'rect':
      return { ...base, k: 'rect', x1: op.x1, y1: op.y1, x2: op.x2, y2: op.y2 };
    case 'ellipse':
      return {
        ...base,
        k: 'ellipse',
        cx: (op.x1 + op.x2) / 2,
        cy: (op.y1 + op.y2) / 2,
        rx: Math.abs(op.x2 - op.x1) / 2,
        ry: Math.abs(op.y2 - op.y1) / 2,
      };
    case 'arrow':
      return { ...base, k: 'line', x1: op.x1, y1: op.y1, x2: op.x2, y2: op.y2, head: 'end' };
    case 'line':
      return { ...base, k: 'line', x1: op.x1, y1: op.y1, x2: op.x2, y2: op.y2, head: 'none' };
    case 'text':
      return { ...base, k: 'text', x: op.x, y: op.y, text: op.text, size: 22 };
    default:
      return null;
  }
}
export const LEGACY = new Set(['stroke', 'rect', 'ellipse', 'arrow', 'line', 'text']);
export const OP_TYPES = new Set([...LEGACY, 'add', 'rep', 'upd', 'del', 'z', 'batch']);

// ---------------------------------------------------------------- the scene and the reducer
export const newScene = () => ({ order: [], map: Object.create(null) });
export function cloneScene(s) {
  const m = Object.create(null);
  for (const id of s.order) m[id] = s.map[id];
  return { order: s.order.slice(), map: m };
}
function put(s, o, at) {
  if (!s.map[o.id]) {
    if (at == null || at >= s.order.length) s.order.push(o.id);
    else s.order.splice(at, 0, o.id);
  }
  s.map[o.id] = o;
}
function take(s, id) {
  if (!s.map[id]) return null;
  const o = s.map[id];
  delete s.map[id];
  const i = s.order.indexOf(id);
  if (i >= 0) s.order.splice(i, 1);
  return o;
}
// Applies one op to a scene (mutating it). Returns the inverse op list so the client can undo.
export function applyOp(s, op, { trusted = true } = {}) {
  const inv = [];
  const go = o => {
    if (o.t === 'batch') {
      if (!Array.isArray(o.ops) || o.ops.length > 400) throw new SceneError('batch_too_large');
      for (const x of o.ops) if (x.t !== 'batch') go(x);
      return;
    }
    if (LEGACY.has(o.t)) {
      const ob = legacyToObject(o);
      if (ob) {
        put(s, trusted ? ob : cleanObject(ob));
        inv.push({ t: 'del', id: ob.id });
      }
      return;
    }
    if (o.t === 'add') {
      const ob = trusted ? o.o : cleanObject(o.o);
      if (s.map[ob.id]) throw new SceneError('id_taken');
      put(s, ob, o.at >= 0 ? o.at : undefined);
      inv.push({ t: 'del', id: ob.id });
    } else if (o.t === 'rep') {
      const ob = trusted ? o.o : cleanObject(o.o);
      const old = s.map[ob.id];
      if (!old) throw new SceneError('object_missing');
      s.map[ob.id] = ob;
      inv.push({ t: 'rep', o: old });
    } else if (o.t === 'upd') {
      const old = s.map[o.id];
      if (!old) return; // updating something already deleted is a no-op, not an error: two people can race
      const patch = {};
      const prev = {};
      for (const [f, v] of Object.entries(o.p || {})) {
        if (f === 'id' || f === 'k' || f === 'by') continue;
        patch[f] = v;
        prev[f] = old[f] === undefined ? null : old[f];
      }
      const next = { ...old };
      for (const [f, v] of Object.entries(patch)) {
        if (v === null) delete next[f];
        else next[f] = v;
      }
      const clean = trusted ? next : cleanObject(next);
      s.map[o.id] = clean;
      inv.push({ t: 'upd', id: o.id, p: prev });
    } else if (o.t === 'del') {
      for (const id of o.ids || [o.id]) {
        const at = s.order.indexOf(id);
        const old = take(s, id);
        if (old) inv.push({ t: 'add', o: old, at });
      }
    } else if (o.t === 'z') {
      const ids = (o.ids || []).filter(id => s.map[id]);
      const before = s.order.slice();
      const set = new Set(ids);
      const rest = s.order.filter(id => !set.has(id));
      const mine = s.order.filter(id => set.has(id));
      if (o.to === 'front') s.order = [...rest, ...mine];
      else if (o.to === 'back') s.order = [...mine, ...rest];
      else if (o.to === 'up' || o.to === 'down') {
        const o2 = s.order.slice();
        const step = o.to === 'up' ? 1 : -1;
        const idx = step > 0 ? [...o2.keys()].reverse() : [...o2.keys()];
        for (const i of idx) {
          const j = i + step;
          if (set.has(o2[i]) && j >= 0 && j < o2.length && !set.has(o2[j])) [o2[i], o2[j]] = [o2[j], o2[i]];
        }
        s.order = o2;
      }
      inv.push({ t: 'order', order: before });
    } else if (o.t === 'order') {
      s.order = o.order.filter(id => s.map[id]);
    } else throw new SceneError('op_type_invalid');
  };
  go(op);
  return inv.reverse();
}
export function sceneFromOps(ops, opts) {
  const s = newScene();
  for (const op of ops) {
    try {
      applyOp(s, op, opts);
    } catch {
      /* a bad op in an old log must not blank the whole board */
    }
  }
  return s;
}
export const objectsOf = s => s.order.map(id => s.map[id]);

// ---------------------------------------------------------------- placement of generated kinds
// Generated kinds draw in local units around (0,0); x, y, sc and rot place them on the board.
export function place(prims, o) {
  const sc = o.sc ?? 1,
    rot = o.rot ?? 0,
    ox = o.x ?? 0,
    oy = o.y ?? 0;
  if (!rot && sc === 1 && !ox && !oy) return prims;
  const f = p => {
    const q = [p[0] * sc, p[1] * sc];
    const r = rot ? V.rotate(q, rot) : q;
    return [r[0] + ox, r[1] + oy];
  };
  return prims.map(m => {
    const n = { ...m };
    if (m.pts) n.pts = m.pts.map(f);
    if (m.c) n.c = f(m.c);
    if (m.p) n.p = f(m.p);
    if (m.rx !== undefined) {
      n.rx = m.rx * sc;
      n.ry = m.ry * sc;
      n.rot = (m.rot || 0) + rot;
    }
    if (m.w !== undefined && m.t === 'path') n.w = m.w; // line weight stays what the person chose
    if (m.t === 'text') {
      n.size = m.size * sc;
      n.rot = (m.rot || 0) + rot;
    }
    if (m.t === 'img') {
      n.w = m.w * sc;
      n.h = m.h * sc;
      n.rot = (m.rot || 0) + rot;
    }
    return n;
  });
}

// ---------------------------------------------------------------- built-in kinds that need no library
const dashOf = (d, w) => (d === 'dash' ? [w * 4, w * 3] : d === 'dot' ? [w, w * 2.2] : null);
// A pen stroke with pressure: an outline polygon whose width follows the pressure at each point.
export function pressureOutline(pts, w) {
  const n = pts.length;
  if (n < 2) return null;
  const left = [],
    right = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)],
      b = pts[Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = Math.hypot(dx, dy) || 1;
    const hw = (w * (0.3 + 0.9 * (pts[i][2] ?? 0.5))) / 2;
    const nx = (-dy / l) * hw,
      ny = (dx / l) * hw;
    left.push([pts[i][0] + nx, pts[i][1] + ny]);
    right.push([pts[i][0] - nx, pts[i][1] - ny]);
  }
  return [...left, ...right.reverse()];
}
registerKind('stroke', {
  prims: o => {
    const w = o.w || 3;
    if (o.vw && o.pts.length > 1) {
      const poly = pressureOutline(o.pts, w);
      if (poly)
        return [
          {
            t: 'path',
            pts: poly,
            closed: true,
            fill: o.color || '#14201c',
            stroke: o.color || '#14201c',
            w: 0.6,
            smooth: false,
            op: o.op,
          },
        ];
    }
    return [
      {
        t: 'path',
        pts: o.pts,
        stroke: o.color || '#14201c',
        w,
        hl: !!o.hl,
        smooth: o.smooth !== false,
        dash: dashOf(o.dash, w),
        op: o.hl ? 0.38 : o.op,
      },
    ];
  },
});
// Connectors: a line with `from` and `to` ids follows those objects. The resolver tells it where they are (the board sets it to the
// current scene; the server sets it to the scene being exported).
let resolver = null;
export const setResolver = f => {
  resolver = f;
};
function anchorOn(box, toward) {
  const c = V.boxCentre(box),
    d = V.sub(toward, c);
  if (!d[0] && !d[1]) return c;
  const sx = d[0] ? box.w / 2 / Math.abs(d[0]) : Infinity,
    sy = d[1] ? box.h / 2 / Math.abs(d[1]) : Infinity;
  const k = Math.min(sx, sy);
  return [c[0] + d[0] * k, c[1] + d[1] * k];
}
export function connectorEnds(o) {
  let a = [o.x1, o.y1],
    b = [o.x2, o.y2];
  if (resolver && (o.from || o.to)) {
    const A = o.from ? resolver(o.from) : null,
      B = o.to ? resolver(o.to) : null;
    const ca = A ? V.boxCentre(boundsOf(A)) : a,
      cb = B ? V.boxCentre(boundsOf(B)) : b;
    if (A) a = anchorOn(boundsOf(A), cb);
    if (B) b = anchorOn(boundsOf(B), ca);
  }
  return [a, b];
}
registerKind('line', {
  prims: o => {
    const [pa, pb] = connectorEnds(o);
    o = { ...o, x1: pa[0], y1: pa[1], x2: pb[0], y2: pb[1] };
    const out = [
      {
        t: 'path',
        pts: [
          [o.x1, o.y1],
          [o.x2, o.y2],
        ],
        stroke: o.color || '#14201c',
        w: o.w || 3,
        dash: dashOf(o.dash, o.w || 3),
        op: o.op,
      },
    ];
    const w = o.w || 3,
      L = 10 + w * 2.2,
      a = V.angleOf([o.x1, o.y1], [o.x2, o.y2]);
    const head = (px, py, ang) =>
      out.push({
        t: 'path',
        pts: [
          [px - L * Math.cos(ang - 0.42), py - L * Math.sin(ang - 0.42)],
          [px, py],
          [px - L * Math.cos(ang + 0.42), py - L * Math.sin(ang + 0.42)],
        ],
        stroke: o.color || '#14201c',
        w,
        op: o.op,
      });
    if (o.head === 'end' || o.head === 'both') head(o.x2, o.y2, a);
    if (o.head === 'both') head(o.x1, o.y1, a + Math.PI);
    return out;
  },
});
registerKind('rect', {
  prims: o => {
    const x = Math.min(o.x1, o.x2),
      y = Math.min(o.y1, o.y2),
      w = Math.abs(o.x2 - o.x1),
      h = Math.abs(o.y2 - o.y1);
    const r = Math.min(o.r || 0, w / 2, h / 2);
    let pts;
    if (r > 0.5) {
      pts = [];
      const arc = (cx, cy, a0) => {
        for (let i = 0; i <= 6; i++) {
          const a = a0 + (i / 6) * (Math.PI / 2);
          pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
        }
      };
      arc(x + w - r, y + h - r, 0);
      arc(x + r, y + h - r, Math.PI / 2);
      arc(x + r, y + r, Math.PI);
      arc(x + w - r, y + r, Math.PI * 1.5);
    } else
      pts = [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ];
    return [
      {
        t: 'path',
        pts,
        closed: true,
        stroke: o.color || '#14201c',
        w: o.w || 3,
        fill: o.fill && o.fill !== 'none' ? o.fill : null,
        dash: dashOf(o.dash, o.w || 3),
        op: o.op,
      },
    ];
  },
});
registerKind('ellipse', {
  prims: o => [
    {
      t: 'ellipse',
      c: [o.cx, o.cy],
      rx: o.rx,
      ry: o.ry,
      rot: o.rot || 0,
      a0: o.a0,
      a1: o.a1,
      stroke: o.color || '#14201c',
      w: o.w || 3,
      fill: o.fill && o.fill !== 'none' ? o.fill : null,
      dash: dashOf(o.dash, o.w || 3),
      op: o.op,
    },
  ],
});
registerKind('poly', {
  prims: o => [
    {
      t: 'path',
      pts: o.pts,
      closed: !!o.closed,
      stroke: o.color || '#14201c',
      w: o.w || 3,
      fill: o.closed && o.fill && o.fill !== 'none' ? o.fill : null,
      dash: dashOf(o.dash, o.w || 3),
      op: o.op,
    },
  ],
});
export const FONT_STACK = {
  sans: 'Figtree, system-ui, sans-serif',
  serif: 'Fraunces, Georgia, serif',
  mono: 'ui-monospace, Menlo, Consolas, monospace',
  hand: '"Segoe Print","Bradley Hand",cursive',
};
export function textLines(o) {
  const size = o.size || 22;
  const lines = wrapText(o.text || '', o.bw || 0, size, o.bold);
  return { size, lines, lh: size * 1.3 };
}
registerKind('text', {
  prims: o => {
    const { size, lines, lh } = textLines(o);
    const out = [];
    if (o.bg && o.bg !== 'none') {
      const w = Math.max(...lines.map(l => textWidth(l, size, o.bold)), 10) + 12;
      out.push({
        t: 'path',
        pts: [
          [o.x - 6, o.y - size],
          [o.x - 6 + w, o.y - size],
          [o.x - 6 + w, o.y - size + lines.length * lh + 6],
          [o.x - 6, o.y - size + lines.length * lh + 6],
        ],
        closed: true,
        fill: o.bg,
        stroke: null,
        w: 0,
      });
    }
    lines.forEach((l, i) => {
      const pre = o.bullet ? '• ' : '';
      out.push({
        t: 'text',
        p: [o.x, o.y + i * lh],
        s: (i === 0 ? pre : o.bullet ? '  ' : '') + l,
        size,
        color: o.color || '#14201c',
        font: o.font || 'sans',
        bold: !!o.bold,
        italic: !!o.italic,
        under: !!o.under,
        anchor: o.align || 'start',
        rot: 0,
        op: o.op,
      });
    });
    return out;
  },
});

// ---------------------------------------------------------------- prims -> bounds, hit test
const primCache = new WeakMap();
export function primsOf(o) {
  const k = KINDS[o.k];
  const vol = k?.volatile || (o.k === 'line' && (o.from || o.to));
  let c = vol ? null : primCache.get(o);
  if (c) return c;
  let list = [];
  try {
    list = k ? place(k.prims(o), KINDS_PLACED.has(o.k) ? o : {}) : [];
  } catch {
    list = [];
  }
  if (!vol) primCache.set(o, list);
  return list;
}
// Kinds drawn in local units and moved with x, y, sc, rot. Direct-coordinate kinds (stroke, line, ...) are not.
export const KINDS_PLACED = new Set();
export function registerPlaced(kind, impl) {
  registerKind(kind, impl);
  KINDS_PLACED.add(kind);
}
const TEXT_H = 1.25;
export function primBox(m) {
  if (m.t === 'path') {
    const b = V.bbox(m.pts);
    const pad = (m.w || 0) / 2;
    return { x: b.x - pad, y: b.y - pad, w: b.w + 2 * pad, h: b.h + 2 * pad, x2: b.x2 + pad, y2: b.y2 + pad };
  }
  if (m.t === 'ellipse') {
    const r = Math.max(m.rx, m.ry) + (m.w || 0) / 2;
    if (!m.rot) {
      return {
        x: m.c[0] - m.rx - (m.w || 0) / 2,
        y: m.c[1] - m.ry - (m.w || 0) / 2,
        w: 2 * m.rx + (m.w || 0),
        h: 2 * m.ry + (m.w || 0),
        x2: m.c[0] + m.rx + (m.w || 0) / 2,
        y2: m.c[1] + m.ry + (m.w || 0) / 2,
      };
    }
    const c = Math.cos(m.rot),
      s = Math.sin(m.rot);
    const ex = Math.hypot(m.rx * c, m.ry * s),
      ey = Math.hypot(m.rx * s, m.ry * c);
    return { x: m.c[0] - ex, y: m.c[1] - ey, w: 2 * ex, h: 2 * ey, x2: m.c[0] + ex, y2: m.c[1] + ey, r };
  }
  if (m.t === 'text') {
    const w = textWidth(m.s, m.size, m.bold);
    const x = m.anchor === 'middle' ? m.p[0] - w / 2 : m.anchor === 'end' ? m.p[0] - w : m.p[0];
    const pts = [
      [x, m.p[1] - m.size],
      [x + w, m.p[1] - m.size],
      [x + w, m.p[1] + m.size * (TEXT_H - 1)],
      [x, m.p[1] + m.size * (TEXT_H - 1)],
    ];
    const q = m.rot ? pts.map(p => V.rotate(p, m.rot, m.p)) : pts;
    return V.bbox(q);
  }
  if (m.t === 'img') {
    const pts = [m.p, [m.p[0] + m.w, m.p[1]], [m.p[0] + m.w, m.p[1] + m.h], [m.p[0], m.p[1] + m.h]];
    return V.bbox(m.rot ? pts.map(p => V.rotate(p, m.rot, m.p)) : pts);
  }
  return { x: 0, y: 0, w: 0, h: 0, x2: 0, y2: 0 };
}
export function boundsOf(o) {
  let b = null;
  for (const m of primsOf(o)) b = V.unionBox(b, primBox(m));
  return b || { x: 0, y: 0, w: 0, h: 0, x2: 0, y2: 0 };
}
export function boundsOfMany(objs) {
  let b = null;
  for (const o of objs) b = V.unionBox(b, boundsOf(o));
  return b;
}
function hitPrim(m, p, tol) {
  if (m.t === 'path') {
    const t = tol + (m.w || 0) / 2;
    for (let i = 1; i < m.pts.length; i++) if (V.segDist(p, m.pts[i - 1], m.pts[i]).d <= t) return true;
    if (m.closed && m.pts.length > 2) {
      if (V.segDist(p, m.pts[m.pts.length - 1], m.pts[0]).d <= t) return true;
      if (m.fill && V.pointInPolygon(p, m.pts)) return true;
    }
    if (m.pts.length === 1) return V.dist(p, m.pts[0]) <= t;
    return false;
  }
  if (m.t === 'ellipse') {
    const q = V.rotate(p, -(m.rot || 0), m.c);
    const rx = Math.max(m.rx, 0.5),
      ry = Math.max(m.ry, 0.5);
    const u = (q[0] - m.c[0]) / rx,
      v = (q[1] - m.c[1]) / ry,
      rr = Math.hypot(u, v);
    if (m.fill && rr <= 1) return true;
    const edge = Math.abs(rr - 1) * Math.min(rx, ry);
    return edge <= tol + (m.w || 0) / 2;
  }
  return V.boxContains(primBox(m), p, tol);
}
export function hitObject(o, p, tol = 6) {
  const b = boundsOf(o);
  if (!V.boxContains(b, p, tol + 2)) return false;
  return primsOf(o).some(m => hitPrim(m, p, tol));
}
// Topmost object under a point, skipping locked ones when `skipLocked`.
export function pick(s, p, tol = 6, skipLocked = false) {
  for (let i = s.order.length - 1; i >= 0; i--) {
    const o = s.map[s.order[i]];
    if (skipLocked && o.lock) continue;
    if (hitObject(o, p, tol)) return o;
  }
  // Nothing was touched exactly: a click inside an unfilled box, oval or polygon still picks it (the smallest one that holds the point).
  let best = null,
    bestArea = Infinity;
  for (const id of s.order) {
    const o = s.map[id];
    if (skipLocked && o.lock) continue;
    if (!['rect', 'ellipse', 'poly'].includes(o.k) || (o.k === 'poly' && !o.closed)) continue;
    const b = boundsOf(o);
    if (!V.boxContains(b, p, 0)) continue;
    const inside = primsOf(o).some(
      m =>
        (m.t === 'path' && m.closed && V.pointInPolygon(p, m.pts)) ||
        (m.t === 'ellipse' &&
          Math.hypot(
            (V.rotate(p, -(m.rot || 0), m.c)[0] - m.c[0]) / (m.rx || 1),
            (V.rotate(p, -(m.rot || 0), m.c)[1] - m.c[1]) / (m.ry || 1),
          ) <= 1),
    );
    if (inside && b.w * b.h < bestArea) {
      best = o;
      bestArea = b.w * b.h;
    }
  }
  return best;
}
export function pickInBox(s, box, { mode = 'touch' } = {}) {
  const out = [];
  for (const id of s.order) {
    const o = s.map[id];
    const b = boundsOf(o);
    if (mode === 'inside' ? V.boxInside(b, box) : V.boxesOverlap(b, box)) out.push(o);
  }
  return out;
}
export function pickInLasso(s, poly) {
  const out = [];
  for (const id of s.order) {
    const o = s.map[id];
    const b = boundsOf(o);
    const c = V.boxCentre(b);
    if (
      V.pointInPolygon(c, poly) ||
      primsOf(o).some(m => m.t === 'path' && m.pts.some(q => V.pointInPolygon(q, poly)))
    )
      out.push(o);
  }
  return out;
}
// Objects that belong together: everything sharing a group id with any picked object.
export function expandGroups(s, objs) {
  const gs = new Set(objs.map(o => o.g).filter(Boolean));
  const ids = new Set(objs.map(o => o.id));
  if (gs.size) for (const id of s.order) if (gs.has(s.map[id].g)) ids.add(id);
  return s.order.filter(id => ids.has(id)).map(id => s.map[id]);
}

// ---------------------------------------------------------------- transforming an object by a matrix [a,b,c,d,e,f]
// Returns the replacement object (op 'rep'). Placed kinds keep their shape and only move, scale uniformly and rotate.
export function transformObject(o, M) {
  const ap = p => V.applyM(M, p);
  const det = M[0] * M[3] - M[1] * M[2];
  const sx = Math.hypot(M[0], M[1]),
    sy = Math.hypot(M[2], M[3]);
  const rot = Math.atan2(M[1], M[0]);
  const uniform = Math.abs(sx - sy) < 1e-6;
  const sc = Math.sqrt(Math.abs(det));
  if (o.k === 'stroke' || o.k === 'poly')
    return { ...o, pts: o.pts.map(p => [...ap(p), ...(p.length > 2 ? [p[2]] : [])]), w: o.w };
  if (o.k === 'line') {
    const a = ap([o.x1, o.y1]),
      b = ap([o.x2, o.y2]);
    return { ...o, x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
  }
  if (o.k === 'dim') {
    const a = ap([o.x1, o.y1]),
      b = ap([o.x2, o.y2]);
    return { ...o, x1: a[0], y1: a[1], x2: b[0], y2: b[1], off: (o.off || 0) * sc };
  }
  if (o.k === 'rect') {
    const pts = [
      [o.x1, o.y1],
      [o.x2, o.y1],
      [o.x2, o.y2],
      [o.x1, o.y2],
    ].map(ap);
    if (Math.abs(M[1]) < 1e-9 && Math.abs(M[2]) < 1e-9) {
      const b = V.bbox(pts);
      return { ...o, x1: b.x, y1: b.y, x2: b.x2, y2: b.y2, r: (o.r || 0) * sc };
    }
    const { x1, y1, x2, y2, r, ...rest } = o;
    return { ...rest, k: 'poly', pts: pts.map(p => [p[0], p[1]]), closed: true };
  }
  if (o.k === 'ellipse') {
    const c = ap([o.cx, o.cy]);
    const rotated = Math.abs(Math.sin(rot)) > 1e-9 || !uniform;
    if (!rotated) return { ...o, cx: c[0], cy: c[1], rx: o.rx * Math.abs(M[0]), ry: o.ry * Math.abs(M[3]) };
    if (uniform) return { ...o, cx: c[0], cy: c[1], rx: o.rx * sx, ry: o.ry * sx, rot: (o.rot || 0) + rot };
    return { ...o, cx: c[0], cy: c[1], rx: o.rx * sx, ry: o.ry * sy, rot: (o.rot || 0) + rot };
  }
  if (o.k === 'text') {
    const p = ap([o.x, o.y]);
    return {
      ...o,
      x: p[0],
      y: p[1],
      size: Math.min(400, Math.max(6, (o.size || 22) * sc)),
      bw: o.bw ? o.bw * sc : o.bw,
    };
  }
  // placed kinds: image, sticky, symbol, eq, solid, plane, graph, table, chart, timer, ...
  const p = ap([o.x || 0, o.y || 0]);
  const out = { ...o, x: p[0], y: p[1], sc: Math.min(50, Math.max(0.05, (o.sc ?? 1) * sc)) };
  if (Math.abs(rot) > 1e-9) out.rot = (o.rot || 0) + rot;
  return out;
}
export const moveObject = (o, dx, dy) => transformObject(o, V.moveM(dx, dy));

// ---------------------------------------------------------------- eraser that cuts strokes instead of deleting them whole
// Returns the pieces of a stroke that stay after erasing a circle of radius r at c (pieces with < 2 points vanish).
export function eraseFromStroke(pts, c, r) {
  const pieces = [];
  let cur = [];
  const dense = [];
  for (let i = 0; i < pts.length; i++) {
    dense.push(pts[i]);
    if (i < pts.length - 1) {
      const d = V.dist(pts[i], pts[i + 1]);
      const n = Math.ceil(d / Math.max(2, r / 2));
      for (let k = 1; k < n; k++) dense.push(V.lerp(pts[i], pts[i + 1], k / n));
    }
  }
  let touched = false;
  for (const p of dense) {
    if (V.dist(p, c) <= r) {
      touched = true;
      if (cur.length > 1) pieces.push(cur);
      cur = [];
    } else cur.push(p);
  }
  if (cur.length > 1) pieces.push(cur);
  return { touched, pieces };
}

// ---------------------------------------------------------------- arrangement: align, distribute, grid snap
export function alignObjects(objs, how) {
  const bs = objs.map(boundsOf);
  const all = bs.reduce((a, b) => V.unionBox(a, b), null);
  return objs.map((o, i) => {
    const b = bs[i];
    let dx = 0,
      dy = 0;
    if (how === 'left') dx = all.x - b.x;
    else if (how === 'right') dx = all.x2 - b.x2;
    else if (how === 'centre') dx = all.x + all.w / 2 - (b.x + b.w / 2);
    else if (how === 'top') dy = all.y - b.y;
    else if (how === 'bottom') dy = all.y2 - b.y2;
    else if (how === 'middle') dy = all.y + all.h / 2 - (b.y + b.h / 2);
    return moveObject(o, dx, dy);
  });
}
export function distributeObjects(objs, axis) {
  if (objs.length < 3) return objs.slice();
  const bs = objs.map(boundsOf);
  const idx = objs.map((_, i) => i).sort((a, b) => (axis === 'h' ? bs[a].x - bs[b].x : bs[a].y - bs[b].y));
  const first = bs[idx[0]],
    last = bs[idx[idx.length - 1]];
  const total = axis === 'h' ? last.x2 - first.x : last.y2 - first.y;
  const used = idx.reduce((s, i) => s + (axis === 'h' ? bs[i].w : bs[i].h), 0);
  const gap = (total - used) / (idx.length - 1);
  const out = objs.slice();
  let cursor = axis === 'h' ? first.x : first.y;
  for (const i of idx) {
    const b = bs[i];
    const d = axis === 'h' ? cursor - b.x : cursor - b.y;
    out[i] = axis === 'h' ? moveObject(objs[i], d, 0) : moveObject(objs[i], 0, d);
    cursor += (axis === 'h' ? b.w : b.h) + gap;
  }
  return out;
}

// ---------------------------------------------------------------- ids
let counter = 0;
export function newId(prefix = 'x') {
  counter = (counter + 1) % 1e6;
  const rnd = Math.floor(Math.random() * 36 ** 4)
    .toString(36)
    .padStart(4, '0');
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}${rnd}`.slice(0, 40);
}
export const withId = (o, by) => ({ ...o, id: o.id || newId('o'), ...(by ? { by } : {}) });

// ---------------------------------------------------------------- compaction: a scene back into a short log
export function opsFromScene(s) {
  return s.order.map(id => ({ t: 'add', o: s.map[id] }));
}
export function sceneStats(s) {
  const kinds = {};
  for (const id of s.order) kinds[s.map[id].k] = (kinds[s.map[id].k] || 0) + 1;
  return { count: s.order.length, kinds };
}
