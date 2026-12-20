// Typeset formulas on the board. The source is plain, teacher-friendly text:
//   x^2 + 3x - 4 = 0     a/b     (x+1)/(x-1)     sqrt(x^2+y^2)     root(3, 8)     sum(i=1, n, i^2)     int(0, 1, x dx)
//   H2O is typeset H₂O when written chem(H2O);  alpha beta pi theta  ->  Greek;  <= >= != +- -> are turned into symbols.
// The result is prims (paths and text) laid out around a baseline, identical in the browser and in the exported PDF.
import { textWidth, registerPlaced } from './scene.js';

const GREEK = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  theta: 'θ',
  lambda: 'λ',
  mu: 'μ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  phi: 'φ',
  omega: 'ω',
  Delta: 'Δ',
  Omega: 'Ω',
  Sigma: 'Σ',
  Pi: 'Π',
  Theta: 'Θ',
  Phi: 'Φ',
  infty: '∞',
  infinity: '∞',
  degree: '°',
  deg: '°',
};
const SYMBOLS = [
  ['<=', '≤'],
  ['>=', '≥'],
  ['!=', '≠'],
  ['+-', '±'],
  ['->', '→'],
  ['<-', '←'],
  ['=>', '⇒'],
  ['~=', '≈'],
  ['*', '×'],
  ['...', '…'],
];

// ------------------------------------------------------------------ parsing
export function parseFormula(src) {
  const s = String(src);
  let p = 0;
  const peek = () => s[p];
  const ws = () => {
    while (s[p] === ' ') p++;
  };
  const seq = stop => {
    const items = [];
    for (;;) {
      ws();
      if (p >= s.length || (stop && stop.includes(s[p]))) break;
      let a = postfix(atom());
      if (!a) break;
      ws();
      if (s[p] === '/' && s[p + 1] !== '/') {
        p++;
        ws();
        const d = postfix(atom());
        a = { t: 'frac', n: strip(a), d: strip(d || { t: 'text', s: '' }) };
      }
      items.push(a);
    }
    return { t: 'seq', items };
  };
  const strip = a => (a.t === 'paren' && a.keep !== true ? a.inner : a);
  const args = () => {
    // after "name(" read comma separated sequences up to ")"
    const out = [];
    p++; // (
    for (;;) {
      out.push(seq(',)'));
      if (s[p] === ',') {
        p++;
        continue;
      }
      if (s[p] === ')') p++;
      break;
    }
    return out;
  };
  const atom = () => {
    ws();
    if (p >= s.length) return null;
    const ch = s[p];
    if (ch === '(') {
      p++;
      const inner = seq(')');
      if (s[p] === ')') p++;
      return { t: 'paren', inner };
    }
    if (/[0-9.]/.test(ch)) {
      const m = /^[0-9]*\.?[0-9]+|^[0-9]+\.?/.exec(s.slice(p))[0];
      p += m.length;
      return { t: 'text', s: m };
    }
    if (/[A-Za-z]/.test(ch)) {
      const m = /^[A-Za-z]+/.exec(s.slice(p))[0];
      const nm = s[p + m.length] === '(' ? m : null;
      if (nm === 'sqrt') {
        p += m.length;
        const a = args();
        return { t: 'sqrt', arg: a[0] || { t: 'seq', items: [] } };
      }
      if (nm === 'root') {
        p += m.length;
        const a = args();
        return { t: 'sqrt', idx: a[0], arg: a[1] || { t: 'seq', items: [] } };
      }
      if (nm === 'sum' || nm === 'prod' || nm === 'int') {
        p += m.length;
        const a = args();
        return {
          t: 'bigop',
          op: nm === 'sum' ? '∑' : nm === 'prod' ? '∏' : '∫',
          lo: a[0],
          hi: a[1],
          body: a[2],
        };
      }
      if (nm === 'chem') {
        p += m.length;
        const a = args();
        return { t: 'chem', s: raw(a[0]) };
      }
      if (nm === 'abs') {
        p += m.length;
        const a = args();
        return { t: 'bars', arg: a[0] };
      }
      if (nm === 'vec' || nm === 'bar' || nm === 'hat') {
        p += m.length;
        const a = args();
        return { t: 'accent', kind: nm, arg: a[0] };
      }
      if (
        ['sin', 'cos', 'tan', 'log', 'ln', 'lim', 'exp', 'max', 'min', 'sec', 'cosec', 'cot', 'det'].includes(
          m,
        )
      ) {
        p += m.length;
        return { t: 'fn', s: m };
      }
      if (GREEK[m]) {
        p += m.length;
        return { t: 'greek', s: GREEK[m] };
      }
      // variables are single letters; "xy" is x times y
      p++;
      return { t: 'var', s: ch };
    }
    for (const [a, b] of SYMBOLS)
      if (s.startsWith(a, p)) {
        p += a.length;
        return { t: 'op', s: b };
      }
    p++;
    if ('+-=<>'.includes(ch)) return { t: 'op', s: ch === '-' ? '−' : ch };
    return { t: 'text', s: ch };
  };
  const script = () => {
    ws();
    if (s[p] === '(') {
      p++;
      const e = seq(')');
      if (s[p] === ')') p++;
      return e;
    }
    if (s[p] === '-' || s[p] === '+') {
      const sign = s[p++];
      const n = /^[0-9A-Za-z]+/.exec(s.slice(p));
      if (n) p += n[0].length;
      return {
        t: 'seq',
        items: [
          { t: 'op', s: sign === '-' ? '−' : '+' },
          { t: 'text', s: n ? n[0] : '' },
        ],
      };
    }
    const m = /^[0-9]+|^[A-Za-z]/.exec(s.slice(p));
    if (m) {
      p += m[0].length;
      return { t: 'text', s: m[0] };
    }
    return { t: 'text', s: '' };
  };
  const postfix = a => {
    if (!a) return a;
    for (;;) {
      if (s[p] === '^') {
        p++;
        a = { t: 'sup', base: a, exp: script() };
      } else if (s[p] === '_') {
        p++;
        a = { t: 'sub', base: a, sub: script() };
      } else return a;
    }
  };
  const raw = seqNode => (seqNode ? seqNode.items.map(i => i.s ?? '').join('') : '');
  return seq(null);
}

// Chemical formulas: digits after a letter or ")" become subscripts, "^2+" style charges become superscripts.
export function chemify(text) {
  const items = [];
  const re = /([A-Z][a-z]?|\)|\()|(\d+)|(\^?[0-9]*[+-])|(\s*->\s*|\s*=\s*)|(.)/g;
  let m,
    prev = '';
  while ((m = re.exec(text))) {
    if (m[2])
      items.push(
        prev && /[A-Za-z)]/.test(prev.slice(-1))
          ? { t: 'sub', base: { t: 'text', s: '' }, sub: { t: 'text', s: m[2] } }
          : { t: 'text', s: m[2] },
      );
    else if (m[3] && /[+-]$/.test(m[3]) && /\^/.test(m[3]))
      items.push({
        t: 'sup',
        base: { t: 'text', s: '' },
        exp: { t: 'text', s: m[3].replace('^', '').replace('-', '−') },
      });
    else if (m[4]) items.push({ t: 'op', s: /->/.test(m[4]) ? '→' : '=' });
    else items.push({ t: 'text', s: m[0] });
    prev = m[0];
  }
  return { t: 'seq', items };
}

// ------------------------------------------------------------------ layout: every node becomes a box { w, asc, desc, draw(x, baseline) -> prims }
const mk = (w, asc, desc, draw) => ({ w, asc, desc, draw });
export function layout(node, size, color = '#14201c', styled = {}) {
  const L = (n, sz = size, st = styled) => layout(n, sz, color, st);
  const txt = (s, o = {}) => {
    const sz = o.size || size;
    const w = textWidth(s, sz, o.bold);
    return mk(w, sz * 0.78, sz * 0.22, (x, y) => [
      {
        t: 'text',
        p: [x, y],
        s,
        size: sz,
        color,
        font: o.font || (styled.font ?? 'serif'),
        italic: !!o.italic,
        bold: !!o.bold,
        anchor: 'start',
        rot: 0,
      },
    ]);
  };
  switch (node.t) {
    case 'seq': {
      const parts = node.items.map(n => L(n));
      let w = 0,
        asc = size * 0.78,
        desc = size * 0.22;
      for (const b of parts) {
        w += b.w;
        asc = Math.max(asc, b.asc);
        desc = Math.max(desc, b.desc);
      }
      return mk(w, asc, desc, (x, y) => {
        let cx = x;
        return parts.flatMap(b => {
          const o = b.draw(cx, y);
          cx += b.w;
          return o;
        });
      });
    }
    case 'text':
      return txt(node.s);
    case 'var':
      return txt(node.s, { italic: true });
    case 'greek':
      return txt(node.s, { italic: true });
    case 'fn':
      return padded(txt(node.s, { font: 'serif' }), 0, size * 0.18);
    case 'op': {
      const b = txt(node.s, { font: 'serif' });
      const gap = '=+−<>≤≥≠±→←⇒≈×'.includes(node.s) ? size * 0.28 : 0;
      return padded(b, gap, gap);
    }
    case 'paren': {
      const inner = L(node.inner);
      const h = Math.max(inner.asc, size * 0.78) + Math.max(inner.desc, size * 0.22);
      const pw = size * 0.3;
      return mk(inner.w + 2 * pw, inner.asc + size * 0.1, inner.desc + size * 0.1, (x, y) => {
        const top = y - inner.asc - size * 0.05,
          bot = y + inner.desc + size * 0.05;
        const arc = (ax, dir) => {
          const pts = [];
          for (let i = 0; i <= 8; i++) {
            const t = (i / 8) * 2 - 1;
            pts.push([ax + dir * (1 - t * t) * h * 0.06, (top + bot) / 2 + (t * (bot - top)) / 2]);
          }
          return { t: 'path', pts, stroke: color, w: Math.max(1, size / 14) };
        };
        return [arc(x + pw * 0.6, -1), ...inner.draw(x + pw, y), arc(x + pw + inner.w + pw * 0.4, 1)];
      });
    }
    case 'bars': {
      const inner = L(node.arg);
      const pw = size * 0.28;
      return mk(inner.w + 2 * pw, inner.asc + 4, inner.desc + 4, (x, y) => [
        {
          t: 'path',
          pts: [
            [x + pw * 0.5, y - inner.asc - 2],
            [x + pw * 0.5, y + inner.desc + 2],
          ],
          stroke: color,
          w: Math.max(1, size / 14),
        },
        ...inner.draw(x + pw, y),
        {
          t: 'path',
          pts: [
            [x + pw + inner.w + pw * 0.5, y - inner.asc - 2],
            [x + pw + inner.w + pw * 0.5, y + inner.desc + 2],
          ],
          stroke: color,
          w: Math.max(1, size / 14),
        },
      ]);
    }
    case 'accent': {
      const inner = L(node.arg);
      return mk(inner.w, inner.asc + size * 0.25, inner.desc, (x, y) => {
        const ty = y - inner.asc - size * 0.08;
        const line =
          node.kind === 'hat'
            ? [
                [x + inner.w / 2 - size * 0.2, ty + size * 0.1],
                [x + inner.w / 2, ty - size * 0.08],
                [x + inner.w / 2 + size * 0.2, ty + size * 0.1],
              ]
            : [
                [x, ty],
                [x + inner.w, ty],
              ];
        const out = [...inner.draw(x, y), { t: 'path', pts: line, stroke: color, w: Math.max(1, size / 14) }];
        if (node.kind === 'vec')
          out.push({
            t: 'path',
            pts: [
              [x + inner.w - size * 0.2, ty - size * 0.1],
              [x + inner.w, ty],
              [x + inner.w - size * 0.2, ty + size * 0.1],
            ],
            stroke: color,
            w: Math.max(1, size / 14),
          });
        return out;
      });
    }
    case 'sup':
    case 'sub': {
      const base =
        node.base.t === 'text' && node.base.s === '' ? mk(0, size * 0.7, size * 0.2, () => []) : L(node.base);
      const sm = size * 0.66;
      const sc = layout(node.t === 'sup' ? node.exp : node.sub, sm, color, styled);
      const up = node.t === 'sup';
      const dy = up
        ? -(Math.max(base.asc, size * 0.7) - sc.desc - size * 0.05)
        : base.desc + sc.asc - size * 0.28;
      return mk(
        base.w + sc.w + 1,
        up ? Math.max(base.asc, -dy + sc.asc) : base.asc,
        up ? base.desc : Math.max(base.desc, dy + sc.desc),
        (x, y) => [...base.draw(x, y), ...sc.draw(x + base.w + 1, y + dy)],
      );
    }
    case 'frac': {
      const sm = size * 0.88;
      const n = layout(node.n, sm, color, styled),
        d = layout(node.d, sm, color, styled);
      const w = Math.max(n.w, d.w) + size * 0.3;
      const axis = size * 0.28,
        gap = size * 0.12;
      return mk(w, axis + gap + n.desc + n.asc, d.asc + d.desc + gap - axis, (x, y) => [
        ...n.draw(x + (w - n.w) / 2, y - axis - gap - n.desc),
        {
          t: 'path',
          pts: [
            [x + 2, y - axis],
            [x + w - 2, y - axis],
          ],
          stroke: color,
          w: Math.max(1, size / 14),
        },
        ...d.draw(x + (w - d.w) / 2, y - axis + gap + d.asc),
      ]);
    }
    case 'sqrt': {
      const a = L(node.arg);
      const idx = node.idx ? layout(node.idx, size * 0.5, color, styled) : null;
      const tick = size * 0.55 + (idx ? idx.w * 0.6 : 0);
      const top = a.asc + size * 0.28;
      return mk(tick + a.w + size * 0.1, top + size * 0.12, a.desc + size * 0.05, (x, y) => {
        const x0 = x + (idx ? idx.w * 0.6 : 0);
        const out = [
          {
            t: 'path',
            pts: [
              [x0, y - size * 0.25],
              [x0 + size * 0.12, y - size * 0.3],
              [x0 + size * 0.3, y + a.desc + size * 0.02],
              [x0 + size * 0.55, y - top],
              [x + tick + a.w + size * 0.06, y - top],
            ],
            stroke: color,
            w: Math.max(1, size / 13),
            smooth: false,
          },
        ];
        if (idx) out.push(...idx.draw(x, y - top * 0.55));
        out.push(...a.draw(x + tick, y));
        return out;
      });
    }
    case 'bigop': {
      const big = size * 1.7;
      const lo = node.lo ? layout(node.lo, size * 0.62, color, styled) : null,
        hi = node.hi ? layout(node.hi, size * 0.62, color, styled) : null;
      const body = node.body ? L(node.body) : mk(0, 0, 0, () => []);
      const symW = textWidth(node.op, big) * 0.9;
      const w = Math.max(symW, lo?.w || 0, hi?.w || 0);
      const isInt = node.op === '∫';
      return mk(
        w + 4 + body.w,
        Math.max(big * 0.62 + (hi ? hi.asc + hi.desc : 0), body.asc),
        Math.max(big * 0.3 + (lo ? lo.asc + lo.desc : 0), body.desc),
        (x, y) => {
          const out = [
            {
              t: 'text',
              p: [x + (w - symW) / 2, y + big * 0.28],
              s: node.op,
              size: big,
              color,
              font: 'serif',
              anchor: 'start',
              rot: 0,
            },
          ];
          if (hi) out.push(...hi.draw(x + (isInt ? symW * 0.75 : (w - hi.w) / 2), y - big * 0.62));
          if (lo) out.push(...lo.draw(x + (isInt ? symW * 0.2 : (w - lo.w) / 2), y + big * 0.28 + lo.asc));
          out.push(...body.draw(x + w + 4, y));
          return out;
        },
      );
    }
    case 'chem':
      return L(chemify(node.s), size, { ...styled, font: 'sans' });
    default:
      return txt('');
  }
}
function padded(b, l, r) {
  return mk(b.w + l + r, b.asc, b.desc, (x, y) => b.draw(x + l, y));
}
// Whole formula -> { prims, w, h } with the box's top-left at (0,0).
export function typeset(src, size = 28, color = '#14201c') {
  const box = layout(parseFormula(src), size, color);
  const h = box.asc + box.desc;
  return { prims: box.draw(0, box.asc), w: box.w, h };
}
registerPlaced('eq', {
  prims: o => {
    const r = typeset(o.src || '', o.size || 28, o.color || '#14201c');
    const pad = 6;
    const out = [];
    if (o.bg && o.bg !== 'none')
      out.push({
        t: 'path',
        pts: [
          [-pad, -pad],
          [r.w + pad, -pad],
          [r.w + pad, r.h + pad],
          [-pad, r.h + pad],
        ],
        closed: true,
        fill: o.bg,
        stroke: null,
        w: 0,
      });
    return [...out, ...r.prims].map(m => {
      const q = { ...m };
      if (q.pts) q.pts = q.pts.map(a => [a[0] - r.w / 2, a[1] - r.h / 2]);
      if (q.p) q.p = [q.p[0] - r.w / 2, q.p[1] - r.h / 2];
      return q;
    });
  },
});
