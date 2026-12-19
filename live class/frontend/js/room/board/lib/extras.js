// The rest of the board's object kinds: symbols (circuits, logic gates, flowcharts, laboratory glass), tables, charts,
// sticky notes, images, timers, measuring instruments (ruler, protractor, set square), dimension lines, code blocks,
// ruled-line templates and mind-map nodes. Each is drawn from a few fields, so it stays editable and exports cleanly.
import * as V from './vec.js';
import { registerPlaced, registerKind, wrapText, textWidth, FONT_STACK } from './scene.js';
import { dimension, label, INK } from './draw.js';

// ------------------------------------------------------------------ symbols, drawn in a 100 x 100 box centred on (0,0)
const L = (...pts) => ({ t: 'path', pts: pts.map(p => [p[0] - 50, p[1] - 50]) });
const C = (x, y, r, fill = null) => ({ t: 'ellipse', c: [x - 50, y - 50], rx: r, ry: r, rot: 0, fill });
const A = (x, y, rx, ry, a0, a1) => ({ t: 'ellipse', c: [x - 50, y - 50], rx, ry, rot: 0, a0, a1 });
const T = (x, y, s, size = 22) => ({
  t: 'text',
  p: [x - 50, y - 50 + size * 0.35],
  s,
  size,
  anchor: 'middle',
  font: 'sans',
  bold: true,
  rot: 0,
});
const Z = (x, y, w, h, n = 6) => {
  const pts = [[x, y]];
  for (let i = 0; i < n; i++) pts.push([x + (w * (i + 0.5)) / n, y + (i % 2 ? h : -h)]);
  pts.push([x + w, y]);
  return L(...pts);
};
const gateBody = (kind, inv) => {
  const out = [];
  if (kind === 'and')
    out.push(
      L([20, 20], [50, 20]),
      A(50, 50, 30, 30, -Math.PI / 2, Math.PI / 2),
      L([50, 80], [20, 80], [20, 20]),
    );
  if (kind === 'or') {
    const arc = [];
    for (let i = 0; i <= 14; i++) arc.push([20 + 12 * Math.sin((i / 14) * Math.PI), 20 + (60 * i) / 14]);
    const front = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      front.push([
        22 +
          46 * Math.sin(t * Math.PI * 0.5 + (t > 0.5 ? 0 : 0)) ** 1 * 0 +
          22 +
          48 * (1 - Math.abs(2 * t - 1) ** 2.2),
        20 + 60 * t,
      ]);
    }
    out.push(L(...arc), L(...front));
  }
  if (kind === 'not') out.push(L([25, 20], [25, 80], [70, 50], [25, 20]));
  if (inv || kind === 'not') out.push(C(kind === 'not' ? 75 : 79, 50, 5));
  return out;
};
const wire = (x1, y1, x2, y2) => L([x1, y1], [x2, y2]);
export const SYMBOLS = {
  // electricity
  resistor: {
    cat: 'Electricity',
    name: 'Resistor',
    prims: () => [wire(0, 50, 20, 50), Z(20, 50, 60, 14), wire(80, 50, 100, 50)],
  },
  capacitor: {
    cat: 'Electricity',
    name: 'Capacitor',
    prims: () => [wire(0, 50, 42, 50), L([42, 25], [42, 75]), L([58, 25], [58, 75]), wire(58, 50, 100, 50)],
  },
  battery: {
    cat: 'Electricity',
    name: 'Cell / battery',
    prims: () => [
      wire(0, 50, 38, 50),
      L([38, 22], [38, 78]),
      L([52, 35], [52, 65]),
      L([62, 22], [62, 78]),
      L([76, 35], [76, 65]),
      wire(76, 50, 100, 50),
    ],
  },
  bulb: {
    cat: 'Electricity',
    name: 'Lamp',
    prims: () => [
      wire(0, 50, 25, 50),
      C(50, 50, 25),
      L([32, 32], [68, 68]),
      L([68, 32], [32, 68]),
      wire(75, 50, 100, 50),
    ],
  },
  switch: {
    cat: 'Electricity',
    name: 'Switch',
    prims: () => [
      wire(0, 60, 25, 60),
      C(25, 60, 3, '#14201c'),
      L([25, 60], [70, 30]),
      C(75, 60, 3, '#14201c'),
      wire(75, 60, 100, 60),
    ],
  },
  ammeter: {
    cat: 'Electricity',
    name: 'Ammeter',
    prims: () => [wire(0, 50, 25, 50), C(50, 50, 25), T(50, 50, 'A'), wire(75, 50, 100, 50)],
  },
  voltmeter: {
    cat: 'Electricity',
    name: 'Voltmeter',
    prims: () => [wire(0, 50, 25, 50), C(50, 50, 25), T(50, 50, 'V'), wire(75, 50, 100, 50)],
  },
  ground: {
    cat: 'Electricity',
    name: 'Earth',
    prims: () => [wire(50, 10, 50, 50), L([25, 50], [75, 50]), L([34, 63], [66, 63]), L([43, 76], [57, 76])],
  },
  diode: {
    cat: 'Electricity',
    name: 'Diode',
    prims: () => [
      wire(0, 50, 35, 50),
      L([35, 25], [35, 75], [65, 50], [35, 25]),
      L([65, 25], [65, 75]),
      wire(65, 50, 100, 50),
    ],
  },
  inductor: {
    cat: 'Electricity',
    name: 'Inductor / coil',
    prims: () => [
      wire(0, 50, 15, 50),
      A(27.5, 50, 12.5, 12.5, Math.PI, 2 * Math.PI),
      A(52.5, 50, 12.5, 12.5, Math.PI, 2 * Math.PI),
      A(77.5, 50, 12.5, 12.5, Math.PI, 2 * Math.PI),
      wire(90, 50, 100, 50),
    ],
  },
  acsource: {
    cat: 'Electricity',
    name: 'AC supply',
    prims: () => [
      wire(0, 50, 25, 50),
      C(50, 50, 25),
      L([36, 50], [41, 40], [46, 42], [50, 50], [54, 58], [59, 60], [64, 50]),
      wire(75, 50, 100, 50),
    ],
  },
  fuse: {
    cat: 'Electricity',
    name: 'Fuse',
    prims: () => [
      wire(0, 50, 20, 50),
      L([20, 38], [80, 38], [80, 62], [20, 62], [20, 38]),
      wire(20, 50, 80, 50),
      wire(80, 50, 100, 50),
    ],
  },
  // logic gates
  and: {
    cat: 'Logic gates',
    name: 'AND gate',
    prims: () => [...gateBody('and'), wire(0, 35, 20, 35), wire(0, 65, 20, 65), wire(80, 50, 100, 50)],
  },
  or: {
    cat: 'Logic gates',
    name: 'OR gate',
    prims: () => [...gateBody('or'), wire(0, 35, 25, 35), wire(0, 65, 25, 65), wire(70, 50, 100, 50)],
  },
  not: {
    cat: 'Logic gates',
    name: 'NOT gate',
    prims: () => [...gateBody('not'), wire(0, 50, 25, 50), wire(80, 50, 100, 50)],
  },
  nand: {
    cat: 'Logic gates',
    name: 'NAND gate',
    prims: () => [...gateBody('and', true), wire(0, 35, 20, 35), wire(0, 65, 20, 65), wire(84, 50, 100, 50)],
  },
  nor: {
    cat: 'Logic gates',
    name: 'NOR gate',
    prims: () => [...gateBody('or', true), wire(0, 35, 25, 35), wire(0, 65, 25, 65), wire(75, 50, 100, 50)],
  },
  // flowchart
  terminator: {
    cat: 'Flowchart',
    name: 'Start / end',
    prims: () => [
      L([25, 28], [75, 28]),
      A(75, 50, 22, 22, -Math.PI / 2, Math.PI / 2),
      L([75, 72], [25, 72]),
      A(25, 50, 22, 22, Math.PI / 2, (3 * Math.PI) / 2),
    ],
  },
  process: {
    cat: 'Flowchart',
    name: 'Process',
    prims: () => [L([12, 25], [88, 25], [88, 75], [12, 75], [12, 25])],
  },
  decision: {
    cat: 'Flowchart',
    name: 'Decision',
    prims: () => [L([50, 15], [90, 50], [50, 85], [10, 50], [50, 15])],
  },
  inputoutput: {
    cat: 'Flowchart',
    name: 'Input / output',
    prims: () => [L([25, 25], [92, 25], [75, 75], [8, 75], [25, 25])],
  },
  document: {
    cat: 'Flowchart',
    name: 'Document',
    prims: () => [L([12, 22], [88, 22], [88, 70], [70, 76], [50, 70], [30, 64], [12, 70], [12, 22])],
  },
  // laboratory
  beaker: {
    cat: 'Laboratory',
    name: 'Beaker',
    prims: () => [
      L([28, 15], [28, 85], [72, 85], [72, 15]),
      L([22, 15], [28, 15]),
      L([72, 15], [78, 15]),
      L([28, 50], [72, 50]),
    ],
  },
  flask: {
    cat: 'Laboratory',
    name: 'Conical flask',
    prims: () => [
      L([42, 10], [42, 38], [18, 85], [82, 85], [58, 38], [58, 10]),
      L([38, 10], [62, 10]),
      L([30, 62], [70, 62]),
    ],
  },
  testtube: {
    cat: 'Laboratory',
    name: 'Test tube',
    prims: () => [
      L([38, 10], [38, 78]),
      A(50, 78, 12, 12, 0, Math.PI),
      L([62, 78], [62, 10]),
      L([34, 10], [66, 10]),
      L([38, 45], [62, 45]),
    ],
  },
  burette: {
    cat: 'Laboratory',
    name: 'Burette',
    prims: () => [
      L([42, 8], [42, 78], [48, 92], [52, 92], [58, 78], [58, 8], [42, 8]),
      L([34, 55], [66, 55]),
      L([42, 25], [58, 25]),
      L([42, 35], [58, 35]),
      L([42, 45], [58, 45]),
    ],
  },
  bunsen: {
    cat: 'Laboratory',
    name: 'Bunsen burner',
    prims: () => [
      L([42, 40], [42, 82], [58, 82], [58, 40], [42, 40]),
      L([30, 90], [70, 90]),
      L([42, 82], [38, 90]),
      L([58, 82], [62, 90]),
      L([50, 38], [44, 22], [50, 8], [56, 22], [50, 38]),
    ],
  },
  thermometer: {
    cat: 'Laboratory',
    name: 'Thermometer',
    prims: () => [
      L([44, 10], [44, 70]),
      A(50, 78, 12, 12, -Math.PI * 0.62, Math.PI * 1.62),
      L([56, 70], [56, 10]),
      A(50, 10, 6, 6, Math.PI, 2 * Math.PI),
      L([50, 25], [50, 74]),
    ],
  },
  // general
  tick: { cat: 'General', name: 'Tick', prims: () => [L([18, 55], [40, 78], [84, 22])] },
  cross: { cat: 'General', name: 'Cross', prims: () => [L([22, 22], [78, 78]), L([78, 22], [22, 78])] },
  star: {
    cat: 'General',
    name: 'Star',
    prims: () => [
      L(
        ...Array.from({ length: 11 }, (_, i) => [
          50 + (i % 2 ? 18 : 42) * Math.cos(-Math.PI / 2 + (i * Math.PI) / 5),
          52 + (i % 2 ? 18 : 42) * Math.sin(-Math.PI / 2 + (i * Math.PI) / 5),
        ]),
      ),
    ],
  },
  bubble: {
    cat: 'General',
    name: 'Speech bubble',
    prims: () => [L([12, 18], [88, 18], [88, 66], [48, 66], [30, 84], [34, 66], [12, 66], [12, 18])],
  },
  arrowblock: {
    cat: 'General',
    name: 'Block arrow',
    prims: () => [L([8, 38], [58, 38], [58, 18], [92, 50], [58, 82], [58, 62], [8, 62], [8, 38])],
  },
  lightbulb: {
    cat: 'General',
    name: 'Idea',
    prims: () => [
      A(50, 38, 22, 22, Math.PI * 0.75 - Math.PI, Math.PI * 2.25 - Math.PI),
      L([40, 60], [40, 74], [60, 74], [60, 60]),
      L([42, 82], [58, 82]),
    ],
  },
  warning: {
    cat: 'General',
    name: 'Warning',
    prims: () => [L([50, 12], [92, 84], [8, 84], [50, 12]), L([50, 38], [50, 62]), C(50, 73, 2.2, '#14201c')],
  },
  // workshop and building (TVET)
  gear: {
    cat: 'Workshop',
    name: 'Gear',
    prims: () => {
      const pts = [];
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8,
          r = i % 2 ? 36 : 44;
        pts.push(
          [50 + r * Math.cos(a), 50 + r * Math.sin(a)],
          [50 + r * Math.cos(a + 0.2), 50 + r * Math.sin(a + 0.2)],
        );
      }
      return [L(...pts, pts[0]), C(50, 50, 12)];
    },
  },
  bolt: {
    cat: 'Workshop',
    name: 'Nut and bolt',
    prims: () => [
      L([30, 20], [70, 20], [78, 40], [70, 60], [30, 60], [22, 40], [30, 20]),
      C(50, 40, 10),
      L([42, 60], [42, 90]),
      L([58, 60], [58, 90]),
    ],
  },
  door: {
    cat: 'Workshop',
    name: 'Door (plan)',
    prims: () => [L([10, 80], [90, 80]), L([10, 80], [10, 10]), A(10, 80, 70, 70, -Math.PI / 2, 0)],
  },
  window: {
    cat: 'Workshop',
    name: 'Window (plan)',
    prims: () => [L([10, 44], [90, 44], [90, 56], [10, 56], [10, 44]), L([10, 50], [90, 50])],
  },
  pipe: {
    cat: 'Workshop',
    name: 'Pipe elbow',
    prims: () => [L([10, 38], [62, 38], [62, 90]), L([10, 62], [38, 62], [38, 90])],
  },
  tap: {
    cat: 'Workshop',
    name: 'Tap / valve',
    prims: () => [
      L([8, 60], [92, 60]),
      L([50, 60], [50, 30]),
      L([30, 30], [70, 30]),
      L([30, 78], [50, 60], [70, 78], [30, 78]),
    ],
  },
};
export const SYMBOL_IDS = Object.keys(SYMBOLS);
export const SYMBOL_CATEGORIES = [...new Set(SYMBOL_IDS.map(k => SYMBOLS[k].cat))];
registerPlaced('symbol', {
  prims: o => {
    const def = SYMBOLS[o.sym];
    if (!def) return [];
    const k = (o.size || 100) / 100;
    const color = o.color || INK;
    const out = def.prims().map(m => {
      const q = { ...m, stroke: m.t === 'text' ? undefined : color, w: o.w || 2.4 };
      if (m.t === 'text') q.color = color;
      if (m.fill && m.fill !== null) q.fill = color;
      if (q.pts) q.pts = q.pts.map(a => [a[0] * k, a[1] * k]);
      if (q.c) q.c = [q.c[0] * k, q.c[1] * k];
      if (q.p) q.p = [q.p[0] * k, q.p[1] * k];
      if (q.rx !== undefined) {
        q.rx *= k;
        q.ry *= k;
      }
      if (q.t === 'text') q.size *= k;
      return q;
    });
    if (o.label)
      out.push(label([0, (50 + 18) * k], o.label, { size: 15 * Math.max(0.8, k), color: '#1d5fa8' }));
    return out;
  },
});

// ------------------------------------------------------------------ table
registerPlaced('table', {
  prims: o => {
    const R = o.rows || 3,
      Cc = o.cols || 3,
      cw = o.cw || 120,
      rh = o.rh || 44,
      size = o.size || 18,
      color = o.color || INK;
    const W = Cc * cw,
      H = R * rh,
      out = [];
    const x0 = -W / 2,
      y0 = -H / 2;
    if (o.head !== false)
      out.push({
        t: 'path',
        pts: [
          [x0, y0],
          [x0 + W, y0],
          [x0 + W, y0 + rh],
          [x0, y0 + rh],
        ],
        closed: true,
        fill: o.fill || '#e6f0ec',
        stroke: null,
        w: 0,
      });
    for (let r = 0; r <= R; r++)
      out.push({
        t: 'path',
        pts: [
          [x0, y0 + r * rh],
          [x0 + W, y0 + r * rh],
        ],
        stroke: color,
        w: r === 0 || r === R ? 2 : 1.2,
      });
    for (let c = 0; c <= Cc; c++)
      out.push({
        t: 'path',
        pts: [
          [x0 + c * cw, y0],
          [x0 + c * cw, y0 + H],
        ],
        stroke: color,
        w: c === 0 || c === Cc ? 2 : 1.2,
      });
    const cells = o.cells || [];
    for (let r = 0; r < R; r++)
      for (let c = 0; c < Cc; c++) {
        const s = cells[r * Cc + c];
        if (!s) continue;
        const lines = wrapText(s, cw - 12, size, r === 0 && o.head !== false);
        const total = lines.length * size * 1.2;
        lines.slice(0, Math.max(1, Math.floor((rh - 4) / (size * 1.2)))).forEach((ln, i) =>
          out.push({
            t: 'text',
            p: [x0 + c * cw + cw / 2, y0 + r * rh + (rh - total) / 2 + size * (1 + i * 1.2) - size * 0.15],
            s: ln,
            size,
            color,
            font: 'sans',
            bold: r === 0 && o.head !== false,
            anchor: 'middle',
            rot: 0,
          }),
        );
      }
    return out;
  },
});

// ------------------------------------------------------------------ charts
export const CHART_COLORS = [
  '#1d5fa8',
  '#b3261e',
  '#1e7b4a',
  '#8a5300',
  '#6a3fa0',
  '#1b3a4b',
  '#c4620a',
  '#b58900',
];
registerPlaced('chart', {
  prims: o => {
    const W = o.bw || 420,
      H = o.bh || 300,
      vals = (o.values || []).map(Number),
      labs = o.labels || [];
    const out = [];
    const n = vals.length;
    if (!n) return out;
    const unit = o.unit || '';
    if (o.title) out.push(label([0, -H / 2 - 10], o.title, { size: 16, color: INK }));
    if (o.type === 'pie') {
      const tot = vals.reduce((a, b) => a + Math.max(0, b), 0) || 1;
      const R = Math.min(W, H) / 2 - 14;
      let a0 = -Math.PI / 2;
      vals.forEach((v, i) => {
        const frac = Math.max(0, v) / tot,
          a1 = a0 + frac * 2 * Math.PI;
        const pts = [[0, 0]];
        const steps = Math.max(2, Math.ceil(frac * 60));
        for (let k = 0; k <= steps; k++)
          pts.push([R * Math.cos(a0 + ((a1 - a0) * k) / steps), R * Math.sin(a0 + ((a1 - a0) * k) / steps)]);
        out.push({
          t: 'path',
          pts,
          closed: true,
          fill: CHART_COLORS[i % CHART_COLORS.length],
          stroke: '#ffffff',
          w: 2,
        });
        const mid = (a0 + a1) / 2;
        if (frac > 0.04)
          out.push(
            label(
              [(R + 26) * Math.cos(mid), (R + 26) * Math.sin(mid) + 5],
              `${labs[i] || ''} ${V.fmt(frac * 100, 1)}%`.trim(),
              { size: 12, color: INK, bold: false },
            ),
          );
        a0 = a1;
      });
      return out;
    }
    const max = Math.max(...vals, 0),
      min = Math.min(...vals, 0);
    const span = max - min || 1;
    const x0 = -W / 2 + 36,
      y0 = H / 2 - 26,
      pw = W - 50,
      ph = H - 56;
    const yv = v => y0 - ((v - min) / span) * ph;
    out.push({
      t: 'path',
      pts: [
        [x0, y0 - ph - 4],
        [x0, y0 + (min < 0 ? 0 : 0)],
        [x0 + pw, y0],
      ],
      stroke: INK,
      w: 1.6,
    });
    for (let k = 0; k <= 4; k++) {
      const v = min + (span * k) / 4;
      out.push(
        {
          t: 'path',
          pts: [
            [x0, yv(v)],
            [x0 + pw, yv(v)],
          ],
          stroke: '#e3ebe7',
          w: 1,
        },
        label([x0 - 4, yv(v) + 4], V.fmt(v, 2), { size: 11, color: '#33413b', bold: false, anchor: 'end' }),
      );
    }
    const bw = pw / n;
    if (o.type === 'line') {
      const pts = vals.map((v, i) => [x0 + bw * (i + 0.5), yv(v)]);
      out.push({ t: 'path', pts, stroke: o.color || '#1d5fa8', w: 2.6, smooth: false });
      pts.forEach(p =>
        out.push({
          t: 'ellipse',
          c: p,
          rx: 4,
          ry: 4,
          rot: 0,
          fill: o.color || '#1d5fa8',
          stroke: '#fff',
          w: 1,
        }),
      );
    } else {
      vals.forEach((v, i) => {
        const top = yv(Math.max(v, 0)),
          bot = yv(Math.min(v, 0));
        out.push({
          t: 'path',
          pts: [
            [x0 + bw * i + bw * 0.14, top],
            [x0 + bw * (i + 1) - bw * 0.14, top],
            [x0 + bw * (i + 1) - bw * 0.14, bot],
            [x0 + bw * i + bw * 0.14, bot],
          ],
          closed: true,
          fill: o.color || CHART_COLORS[i % CHART_COLORS.length],
          stroke: null,
          w: 0,
        });
        out.push(
          label([x0 + bw * (i + 0.5), top - 6], V.fmt(v, 2) + unit, { size: 11, color: INK, bold: false }),
        );
      });
    }
    labs
      .slice(0, n)
      .forEach((l, i) =>
        out.push(label([x0 + bw * (i + 0.5), y0 + 17], l, { size: 12, color: INK, bold: false })),
      );
    return out;
  },
});

// ------------------------------------------------------------------ sticky note, image, code block, ruled lines
registerPlaced('sticky', {
  prims: o => {
    const w = o.bw || 170,
      h = o.bh || 130,
      size = o.size || 16;
    const out = [
      {
        t: 'path',
        pts: [
          [-w / 2 + 3, -h / 2 + 4],
          [w / 2 + 3, -h / 2 + 4],
          [w / 2 + 3, h / 2 + 4],
          [-w / 2 + 3, h / 2 + 4],
        ],
        closed: true,
        fill: '#00000022',
        stroke: null,
        w: 0,
      },
      {
        t: 'path',
        pts: [
          [-w / 2, -h / 2],
          [w / 2, -h / 2],
          [w / 2, h / 2],
          [-w / 2, h / 2],
        ],
        closed: true,
        fill: o.fill || '#fff3a3',
        stroke: '#c9b44a',
        w: 1,
      },
    ];
    const lines = wrapText(o.text || '', w - 20, size);
    lines.slice(0, Math.floor((h - 16) / (size * 1.25))).forEach((ln, i) =>
      out.push({
        t: 'text',
        p: [-w / 2 + 10, -h / 2 + 10 + size + i * size * 1.25],
        s: ln,
        size,
        color: o.color || '#3b3200',
        font: 'hand',
        anchor: 'start',
        rot: 0,
        bold: false,
      }),
    );
    if (o.state === 'pending')
      out.push(label([0, h / 2 - 8], 'waiting for the trainer', { size: 11, color: '#8a5300', bold: false }));
    return out;
  },
});
registerPlaced('image', {
  prims: o => [
    {
      t: 'img',
      p: [-(o.bw || 200) / 2, -(o.bh || 150) / 2],
      w: o.bw || 200,
      h: o.bh || 150,
      src: 'asset:' + (o.asset || ''),
      alt: o.alt || '',
      rot: 0,
    },
  ],
});
registerPlaced('code', {
  prims: o => {
    const size = o.size || 16,
      W = o.bw || 420;
    const lines = String(o.text || '')
      .split('\n')
      .slice(0, 60);
    const H = lines.length * size * 1.35 + 20;
    const out = [
      {
        t: 'path',
        pts: [
          [-W / 2, -H / 2],
          [W / 2, -H / 2],
          [W / 2, H / 2],
          [-W / 2, H / 2],
        ],
        closed: true,
        fill: o.fill || '#14241f',
        stroke: '#0b1612',
        w: 1,
      },
    ];
    lines.forEach((ln, i) =>
      out.push({
        t: 'text',
        p: [-W / 2 + 12, -H / 2 + 12 + size + i * size * 1.35 - 4],
        s: ln.slice(0, Math.floor((W - 20) / (size * 0.6))),
        size,
        color: o.color || '#d7f0e4',
        font: 'mono',
        anchor: 'start',
        rot: 0,
        bold: false,
      }),
    );
    return out;
  },
});
registerPlaced('lines', {
  prims: o => {
    const n = o.n || 12,
      gap = o.gap || 36,
      W = o.bw || 800;
    return Array.from({ length: n }, (_, i) => ({
      t: 'path',
      pts: [
        [-W / 2, i * gap],
        [W / 2, i * gap],
      ],
      stroke: o.color || '#a9bdd0',
      w: 1.2,
    }));
  },
});

// ------------------------------------------------------------------ timer: counts down for everyone from the server's clock
export const clock = { offset: 0, now: () => Date.now() + clock.offset };
export function timerLeft(o, now = clock.now()) {
  if (o.paused) return o.left ?? o.total ?? 0;
  if (o.mode === 'up') return Math.max(0, Math.floor((now - (o.started || now)) / 1000));
  return Math.max(0, Math.ceil(((o.ends || now) - now) / 1000));
}
export const fmtClock = s =>
  `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
registerKind('timer', {
  volatile: true,
  prims: o => {
    const left = timerLeft(o),
      size = o.size || 64;
    const w = size * 3.3,
      h = size * 1.7;
    const done = o.mode !== 'up' && left === 0 && !o.paused;
    const out = [
      {
        t: 'path',
        pts: [
          [o.x - w / 2, o.y - h / 2],
          [o.x + w / 2, o.y - h / 2],
          [o.x + w / 2, o.y + h / 2],
          [o.x - w / 2, o.y + h / 2],
        ],
        closed: true,
        fill: done ? '#fde4e1' : '#eef6f2',
        stroke: done ? '#b3261e' : '#1b3a4b',
        w: 3,
      },
    ];
    out.push({
      t: 'text',
      p: [o.x, o.y + size * 0.3],
      s: fmtClock(left),
      size,
      color: done ? '#b3261e' : left <= 10 && o.mode !== 'up' ? '#b3261e' : '#14201c',
      font: 'mono',
      bold: true,
      anchor: 'middle',
      rot: 0,
    });
    if (o.label)
      out.push({
        t: 'text',
        p: [o.x, o.y - h / 2 + size * 0.32],
        s: o.label,
        size: size * 0.26,
        color: '#4b5b55',
        font: 'sans',
        anchor: 'middle',
        rot: 0,
      });
    return out;
  },
});

// ------------------------------------------------------------------ measuring instruments: a ruler, a protractor and a set square the teacher can drag and rotate
export const PX_PER_CM = 37.8;
registerPlaced('ruler', {
  prims: o => {
    const len = o.len || 400,
      ppu = o.ppu || (o.unit === 'in' ? 96 : o.unit === 'mm' ? 3.78 : o.unit === 'px' ? 10 : PX_PER_CM);
    const h = 44,
      out = [
        {
          t: 'path',
          pts: [
            [-len / 2, -h / 2],
            [len / 2, -h / 2],
            [len / 2, h / 2],
            [-len / 2, h / 2],
          ],
          closed: true,
          fill: '#fff6c9',
          stroke: '#8a7a2a',
          w: 1.4,
          op: 0.92,
        },
      ];
    const unit = o.unit || 'cm';
    const sub = unit === 'cm' ? 10 : unit === 'in' ? 8 : 1;
    const n = Math.floor(len / ppu);
    for (let i = 0; i <= n * sub; i++) {
      const x = -len / 2 + (i * ppu) / sub;
      if (x > len / 2) break;
      const major = i % sub === 0,
        half = sub > 1 && i % (sub / 2) === 0;
      out.push({
        t: 'path',
        pts: [
          [x, -h / 2],
          [x, -h / 2 + (major ? 17 : half ? 12 : 7)],
        ],
        stroke: '#3b3200',
        w: major ? 1.3 : 0.9,
      });
      if (major && i / sub < n + 1)
        out.push({
          t: 'text',
          p: [x, -h / 2 + 31],
          s: String(i / sub),
          size: 11,
          color: '#3b3200',
          font: 'sans',
          anchor: 'middle',
          rot: 0,
          bold: false,
        });
    }
    out.push({
      t: 'text',
      p: [len / 2 - 20, h / 2 - 4],
      s: unit,
      size: 10,
      color: '#3b3200',
      font: 'sans',
      anchor: 'middle',
      rot: 0,
    });
    return out;
  },
});
registerPlaced('protractor', {
  prims: o => {
    const r = o.r || 180,
      out = [];
    const arc = [];
    for (let i = 0; i <= 90; i++)
      arc.push([r * Math.cos(Math.PI + (Math.PI * i) / 90), r * Math.sin(Math.PI + (Math.PI * i) / 90)]);
    out.push({
      t: 'path',
      pts: [...arc, [-r, 0]],
      closed: true,
      fill: '#cfe8f7',
      stroke: '#2a6f98',
      w: 1.4,
      op: 0.55,
    });
    for (let d = 0; d <= 180; d++) {
      const major = d % 10 === 0,
        mid = d % 5 === 0;
      const a = Math.PI - (d * Math.PI) / 180;
      const l1 = major ? 16 : mid ? 11 : 6;
      out.push({
        t: 'path',
        pts: [
          [r * Math.cos(a), -r * Math.sin(a)],
          [(r - l1) * Math.cos(a), -(r - l1) * Math.sin(a)],
        ],
        stroke: '#14455f',
        w: major ? 1.2 : 0.7,
      });
      if (major)
        out.push(
          {
            t: 'text',
            p: [(r - 29) * Math.cos(a), -(r - 29) * Math.sin(a) + 4],
            s: String(d),
            size: 10,
            color: '#14455f',
            font: 'sans',
            anchor: 'middle',
            rot: 0,
          },
          {
            t: 'text',
            p: [(r - 46) * Math.cos(a), -(r - 46) * Math.sin(a) + 4],
            s: String(180 - d),
            size: 9,
            color: '#5b7e93',
            font: 'sans',
            anchor: 'middle',
            rot: 0,
          },
        );
    }
    out.push(
      {
        t: 'path',
        pts: [
          [-r, 0],
          [r, 0],
        ],
        stroke: '#14455f',
        w: 1.4,
      },
      {
        t: 'path',
        pts: [
          [0, -8],
          [0, 8],
        ],
        stroke: '#14455f',
        w: 1.2,
      },
    );
    return out;
  },
});
registerPlaced('setsq', {
  prims: o => {
    const s = o.size || 260,
      d30 = o.deg === '30';
    const pts = d30
      ? [
          [0, 0],
          [s, 0],
          [0, -s * Math.tan(Math.PI / 3) * 0.5],
        ]
      : [
          [0, 0],
          [s, 0],
          [0, -s],
        ];
    const cy = pts.reduce((a, p) => a + p[1], 0) / 3,
      cx = pts.reduce((a, p) => a + p[0], 0) / 3;
    const p2 = pts.map(p => [p[0] - cx, p[1] - cy]);
    const out = [{ t: 'path', pts: p2, closed: true, fill: '#d9f2d9', stroke: '#2f7d32', w: 1.4, op: 0.6 }];
    const inner = p2.map((p, i) => V.lerp(p, V.polygonCentroid(p2), 0.55));
    out.push({ t: 'path', pts: inner, closed: true, stroke: '#2f7d32', w: 1, op: 0.7 });
    const bx = p2[0],
      by = p2[1],
      len = V.dist(bx, by);
    for (let i = 0; (i * PX_PER_CM) / 10 <= len; i++)
      out.push({
        t: 'path',
        pts: [
          [bx[0] + (i * PX_PER_CM) / 10, bx[1]],
          [bx[0] + (i * PX_PER_CM) / 10, bx[1] - (i % 10 === 0 ? 12 : i % 5 === 0 ? 8 : 5)],
        ],
        stroke: '#1d4d20',
        w: 0.8,
      });
    return out;
  },
});

// ------------------------------------------------------------------ dimension annotation between two points, labelled from the board scale
export function dimensionLabel(o) {
  if (o.text) return o.text;
  const px = Math.hypot(o.x2 - o.x1, o.y2 - o.y1);
  const scale = o.scale || PX_PER_CM; // pixels per unit
  return `${V.fmt(px / scale, 2)} ${o.unit || 'cm'}`;
}
registerKind('dim', {
  prims: o =>
    dimension([o.x1, o.y1], [o.x2, o.y2], {
      off: o.off ?? 26,
      text: dimensionLabel(o),
      color: o.color || '#1d5fa8',
    }),
});

// ------------------------------------------------------------------ mind-map node
registerPlaced('mind', {
  prims: o => {
    const size = o.size || 18,
      w = o.bw || Math.max(90, textWidth(o.text || '', size, true) + 34),
      h = o.bh || size * 2.3;
    const col = o.color || '#1b3a4b';
    let shape;
    if (o.shape === 'ellipse')
      shape = { t: 'ellipse', c: [0, 0], rx: w / 2, ry: h / 2, rot: 0, fill: '#eaf5f0', stroke: col, w: 2.2 };
    else {
      const r = o.shape === 'box' ? 4 : h / 2;
      const pts = [];
      const arc = (cx, cy, a0) => {
        for (let i = 0; i <= 6; i++)
          pts.push([
            cx + r * Math.cos(a0 + (i / 6) * (Math.PI / 2)),
            cy + r * Math.sin(a0 + (i / 6) * (Math.PI / 2)),
          ]);
      };
      arc(w / 2 - r, h / 2 - r, 0);
      arc(-w / 2 + r, h / 2 - r, Math.PI / 2);
      arc(-w / 2 + r, -h / 2 + r, Math.PI);
      arc(w / 2 - r, -h / 2 + r, Math.PI * 1.5);
      shape = { t: 'path', pts, closed: true, fill: '#eaf5f0', stroke: col, w: 2.2 };
    }
    return [
      shape,
      {
        t: 'text',
        p: [0, size * 0.35],
        s: o.text || '',
        size,
        color: '#14201c',
        font: 'sans',
        bold: true,
        anchor: 'middle',
        rot: 0,
      },
    ];
  },
});
export { FONT_STACK };
