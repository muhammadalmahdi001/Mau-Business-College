// B11-040: contrast audit of the real stylesheet, light and dark theme, against WCAG 2.2 (LC-413).
import fs from 'node:fs';
import path from 'node:path';
import { multi, sget } from '../../../lib/b11.js';
import { contrast, wcagLevel, fixForeground, parseColor } from '../../../../frontend/js/shared/a11y.js';
const stripComments = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
export function parseCss(css) {
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  const src = stripComments(css);
  while ((m = re.exec(src))) {
    const sel = m[1].trim();
    if (sel.startsWith('@')) continue;
    const decl = {};
    for (const d of m[2].split(';')) {
      const i = d.indexOf(':');
      if (i > 0) decl[d.slice(0, i).trim().toLowerCase()] = d.slice(i + 1).trim();
    }
    rules.push({ sel, decl });
  }
  return rules;
}
export function auditCss(css) {
  const rules = parseCss(css);
  const vars = { light: {}, dark: {} };
  const themes = [];
  for (const r of rules) {
    const dark = /dark/i.test(r.sel);
    for (const [k, v] of Object.entries(r.decl))
      if (k.startsWith('--')) (dark ? vars.dark : vars.light)[k] = v;
  }
  const resolve = (v, th) => {
    let x = v,
      n = 0;
    while (x && /var\(/.test(x) && n++ < 5)
      x = x.replace(
        /var\((--[\w-]+)(?:,\s*([^)]+))?\)/g,
        (_, k, d) => vars[th][k] ?? vars.light[k] ?? d ?? '',
      );
    return x;
  };
  const fails = [],
    pairs = [];
  for (const th of ['light', 'dark']) {
    const rs = rules.filter(
      r => (th === 'dark') === /dark/i.test(r.sel) || (th === 'light' && !/dark/i.test(r.sel)),
    );
    const bgDefault = resolve(
      vars[th]['--bg'] ||
        vars[th]['--background'] ||
        vars[th]['--canvas'] ||
        (th === 'dark' ? '#111' : '#fff'),
      th,
    );
    for (const r of rs) {
      const fg = resolve(r.decl.color, th),
        bg = resolve(r.decl.background || r.decl['background-color'], th) || bgDefault;
      if (!fg || !parseColor(fg) || !parseColor(bg)) continue;
      const ratio = contrast(fg, bg);
      const large =
        /^(\d+(\.\d+)?)(px|rem)/.test(r.decl['font-size'] || '') &&
        parseFloat(r.decl['font-size']) >= (/rem/.test(r.decl['font-size']) ? 1.5 : 24);
      const lvl = wcagLevel(ratio, { large });
      pairs.push({ theme: th, selector: r.sel.slice(0, 80), fg, bg, ratio, level: lvl });
      if (lvl === 'fail')
        fails.push({
          theme: th,
          selector: r.sel.slice(0, 80),
          fg,
          bg,
          ratio,
          fix: fixForeground(fg, bg, large ? 3 : 4.5),
        });
    }
  }
  return {
    checkedPairs: pairs.length,
    fails,
    darkThemeDefined: Object.keys(vars.dark).length > 0 || rules.some(r => /dark/i.test(r.sel)),
  };
}
export default multi({
  id: 'contrast-audit',
  code: 'B11-040',
  group: 'access11',
  order: 4140,
  who: ['admin'],
  st: 'B',
  limit: 'Declared colours only: text on images, gradients and colours set by script are not measured.',
  closes: {
    'LC-413': [
      'B',
      'The shipped stylesheet is audited against WCAG 2.2 AA for light and dark theme with a fixed colour suggested for each failure; colours set by script and text over images are not measured',
    ],
  },
  name: 'Contrast audit of the real stylesheet, light and dark, with fixes',
  summary:
    'Reads the application’s stylesheet, resolves its colour variables for each theme, computes the WCAG 2.2 contrast of every declared text and background pair, and returns each failure with the nearest colour that passes.',
  actions: [
    sget(
      'Audit the stylesheet',
      '/api/v1/b11/a11y/contrast',
      {
        type: 'table',
        rows: 'result.fails',
        cols: [
          { key: 'theme', label: 'Theme' },
          { key: 'selector', label: 'Selector' },
          { key: 'ratio', label: 'Ratio' },
          { key: 'fix', label: 'Use instead' },
        ],
      },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b11/a11y/contrast', { need: 'admin' }, () => {
      const root = path.resolve(ctx.cfg.frontendDir),
        dir = path.join(root, 'css');
      const files = [
        path.join(root, 'app.css'),
        ...(fs.existsSync(dir)
          ? fs
              .readdirSync(dir)
              .filter(n => n.endsWith('.css'))
              .sort()
              .map(n => path.join(dir, n))
          : []),
      ];
      return {
        result: auditCss(
          files
            .filter(f => fs.existsSync(f))
            .map(f => fs.readFileSync(f, 'utf8'))
            .join('\n'),
        ),
      };
    });
  },
});
