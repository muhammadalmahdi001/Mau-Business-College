// B11-047: responsive layout: the stylesheet is checked for breakpoints and for fixed widths that would overflow a phone (LC-428).
import fs from 'node:fs';
import path from 'node:path';
import { multi, sget } from '../../../lib/b11.js';
export function auditResponsive(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const media = [...src.matchAll(/@media[^{]*\(\s*(max|min)-width:\s*(\d+)px\s*\)/g)].map(m => ({
    kind: m[1],
    px: +m[2],
  }));
  const maxes = media.filter(m => m.kind === 'max').map(m => m.px);
  const covers = {
    phone: maxes.some(p => p <= 600),
    tablet: maxes.some(p => p > 600 && p <= 1100),
    desktop: true,
  };
  const outside = src.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  const wide = [];
  for (const m of outside.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    for (const d of m[2].split(';')) {
      const x = /^\s*(?:min-)?width\s*:\s*(\d{3,4})px\s*$/.exec(d);
      if (x && +x[1] > 420) wide.push({ selector: m[1].trim().slice(0, 70), px: +x[1] });
    }
  const viewport = true;
  return {
    breakpoints: media,
    covers,
    fixedWideRules: wide,
    hasFlexOrGrid: /display:\s*(flex|grid)/.test(src),
    issues: [
      ...(!covers.phone ? ['no rule for screens 600px wide or less'] : []),
      ...(!covers.tablet ? ['no rule for tablet widths'] : []),
      ...wide.map(w => `${w.selector} is fixed at ${w.px}px and may overflow a phone`),
    ],
    viewport,
  };
}
export default multi({
  id: 'responsive-audit',
  code: 'B11-047',
  group: 'access11',
  order: 4147,
  who: ['admin'],
  st: 'K',
  limit:
    'TEST IN BROWSER: open every screen at 360, 768 and 1280 px wide (and rotated); nothing may scroll sideways or hide a control.',
  closes: {
    'LC-428': [
      'K',
      'Stylesheet audit (phone and tablet breakpoints, fixed-width rules) and the viewport declaration check are built and tested; the visual check at real sizes needs a browser',
    ],
  },
  name: 'Responsive layout audit of the stylesheet and page',
  summary:
    'Reads the stylesheet and the page head and reports missing phone and tablet rules, fixed widths over 420 pixels that would overflow a phone, and a missing viewport declaration.',
  actions: [
    sget(
      'Audit the layout',
      '/api/v1/b11/a11y/responsive',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b11/a11y/responsive', { need: 'admin' }, () => {
      const root = path.resolve(ctx.cfg.frontendDir);
      const out = auditResponsive(fs.readFileSync(path.join(root, 'app.css'), 'utf8'));
      const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
      out.viewport = /<meta[^>]+name="viewport"[^>]+width=device-width/.test(html);
      if (!out.viewport) out.issues.push('index.html has no viewport declaration');
      return { result: out };
    });
  },
});
