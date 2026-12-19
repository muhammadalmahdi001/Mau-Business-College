// B6-069: reads the stylesheet, resolves its colour variables and calculates the WCAG contrast ratio of every text/background pair it can find; pairs below 4.5:1 are listed.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, tbl } from '../../../lib/b6.js';
const hex = h => {
  h = h.replace('#', '');
  if (h.length === 3) h = [...h].map(c => c + c).join('');
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16));
};
const lum = ([r, g, b]) => {
  const f = v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
export const ratio = (a, b) => {
  const x = lum(hex(a)),
    y = lum(hex(b));
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
export default svc({
  id: 'contrast-auditor',
  code: 'B6-069',
  group: 'observe6',
  order: 715,
  who: ['admin'],
  st: 'P',
  name: 'Contrast auditor: WCAG ratios of the stylesheet’s text and background colour pairs',
  closes: {
    'LC-413': [
      'P',
      'Contrast ratios computed from the stylesheet; full accessibility testing still needs a browser and a screen reader',
    ],
  },
  limit:
    'Only reads colours written as #hex or var(--name) in rules that set both color and background. Gradients, images, hover states set elsewhere and computed styles are not seen. Needs a browser audit (axe/Lighthouse) and screen-reader testing to claim compliance.',
  summary: 'Pairs below 4.5:1 (normal text) fail WCAG AA. The list shows selector, colours and ratio.',
  actions: [
    get(
      'Pairs',
      '/api/v1/b6/observe/contrast',
      tbl('rows', 'selector|Selector', 'fg|Text', 'bg|Background', 'ratio|Ratio', 'pass|AA|bool'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const walk = (d, o = []) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        e.isDirectory() ? walk(p, o) : e.name.endsWith('.css') && o.push(p);
      }
      return o;
    };
    ctx.route('GET', '/api/v1/b6/observe/contrast', { need: 'admin' }, () => {
      const rows = [];
      for (const f of walk(path.join(ctx.cfg.root, 'frontend'))) {
        const css = fs.readFileSync(f, 'utf8');
        const vars = {};
        for (const m of css.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\b/g)) vars[m[1]] = m[2];
        const res = v => {
          v = v.trim();
          const m = /var\((--[\w-]+)/.exec(v);
          if (m) return vars[m[1]] || null;
          const h = /^#[0-9a-fA-F]{3,6}$/.exec(v);
          return h ? h[0] : null;
        };
        for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
          const fg = /(?:^|;)\s*color\s*:\s*([^;]+)/.exec(m[2]),
            bg = /background(?:-color)?\s*:\s*([^;]+)/.exec(m[2]);
          if (!fg || !bg) continue;
          const a = res(fg[1]),
            b = res(bg[1]);
          if (!a || !b) continue;
          const q = ratio(a, b);
          rows.push({
            selector: m[1].trim().slice(0, 60),
            fg: a,
            bg: b,
            ratio: Math.round(q * 100) / 100,
            pass: q >= 4.5,
            file: path.basename(f),
          });
        }
      }
      return {
        rows: rows.sort((x, y) => x.ratio - y.ratio),
        failing: rows.filter(x => !x.pass).length,
        checked: rows.length,
      };
    });
  },
});
