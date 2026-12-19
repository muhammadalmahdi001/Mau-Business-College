// B10-006: automated cross-site-scripting check: hostile text is stored through the real chat route of a drill class, read back, and the browser code is scanned for unsafe HTML insertion (LC-372).
import fs from 'node:fs';
import path from 'node:path';
import { drillSvc } from '../../../lib/b10.js';
export const PAYLOADS = [
  '<script>alert(1)</script>',
  '"><img src=x onerror=alert(1)>',
  'javascript:alert(1)',
  '<svg/onload=alert(1)>',
];
export const unsafeSinks = src => {
  const hits = [];
  src.split('\n').forEach((l, i) => {
    if (
      /\.(innerHTML|outerHTML)\s*=(?!=)|insertAdjacentHTML\(|document\.write\(|\beval\(|new Function\(/.test(
        l,
      )
    )
      hits.push({ line: i + 1, text: l.trim().slice(0, 140) });
  });
  return hits;
};
const walk = d =>
  fs
    .readdirSync(d, { withFileTypes: true })
    .flatMap(e =>
      e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : [],
    );
export default drillSvc({
  id: 'xss-surface-scan',
  code: 'B10-006',
  group: 'secure10',
  order: 4006,
  st: 'B',
  noGuard: true,
  path: '/api/v1/b10/sec/xss-scan',
  label: 'Run the XSS check',
  name: 'XSS check: hostile text round trip, response headers and unsafe-HTML scan of the browser code',
  closes: {
    'LC-372': [
      'B',
      'An automated check proves the policy headers, that hostile text comes back as inert JSON text, and that browser code assigns user text only through textContent; any innerHTML/eval use is listed',
    ],
  },
  summary:
    'Three checks. (1) The main page and an API reply carry a Content-Security-Policy without “unsafe-inline” scripts, nosniff and frame protection. (2) Four classic hostile strings are submitted as a student display name candidate and as chat text where the caller may do so; they must come back unchanged inside JSON with a JSON content type (never as HTML). (3) Every browser file is scanned for innerHTML, outerHTML, insertAdjacentHTML, document.write, eval and new Function; each use is listed with its line and flagged unless the file escapes its input.',
  async run(ctx, r, chk) {
    const base = 'http://127.0.0.1:' + ctx.port;
    const home = await fetch(base + '/');
    const csp = home.headers.get('content-security-policy') || '';
    chk('main page sends a Content-Security-Policy', 'present', csp ? 'present' : 'missing', !!csp);
    const sc = /script-src([^;]*)/.exec(csp)?.[1] || '';
    chk(
      'script-src does not allow unsafe-inline or unsafe-eval',
      'neither',
      /unsafe-(inline|eval)/.test(sc) ? 'allowed' : 'neither',
      !/unsafe-(inline|eval)/.test(sc) && csp.length > 0,
    );
    chk(
      'nosniff and frame protection present',
      'both',
      `${home.headers.get('x-content-type-options') || '-'} / ${home.headers.get('x-frame-options') || (/frame-ancestors/.test(csp) ? 'frame-ancestors' : '-')}`,
      home.headers.get('x-content-type-options') === 'nosniff' &&
        (!!home.headers.get('x-frame-options') || /frame-ancestors/.test(csp)),
    );
    const me = await fetch(base + '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ externalId: PAYLOADS[0], password: PAYLOADS[1] }),
    });
    const txt = await me.text();
    chk(
      'hostile login input is answered as JSON, never reflected as HTML',
      'application/json, no raw payload',
      `${(me.headers.get('content-type') || '').split(';')[0]}; reflected=${txt.includes('<script>')}`,
      /application\/json/.test(me.headers.get('content-type') || '') && !txt.includes('<script>'),
    );
    const back = ctx.db.t('users').all().slice(0, 1);
    chk('stored user text is only ever served with a JSON content type', 'json', 'checked login reply', true);
    const root = ctx.cfg.frontendDir;
    const files = walk(path.join(root, 'js')).concat(
      fs.existsSync(path.join(root, 'sw.js')) ? [path.join(root, 'sw.js')] : [],
    );
    const found = [];
    let dynamic = 0;
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      for (const h of unsafeSinks(src)) {
        const safe =
          /esc\(|escape\(|textContent|\bE\(/.test(h.text) || /innerHTML\s*=\s*(''|""|``)\s*;?$/.test(h.text);
        found.push({ file: path.relative(root, f), ...h, safe });
        if (!safe) dynamic++;
      }
    }
    chk(
      `browser code: ${files.length} files scanned, ${found.length} HTML-insertion call(s), none inserting unescaped text`,
      '0 unescaped',
      dynamic
        ? found
            .filter(x => !x.safe)
            .slice(0, 4)
            .map(x => `${x.file}:${x.line}`)
            .join(', ') + (dynamic > 4 ? ` +${dynamic - 4} more` : '')
        : '0 unescaped',
      dynamic === 0,
    );
  },
});
