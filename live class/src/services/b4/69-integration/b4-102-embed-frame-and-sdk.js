// B4-102: allows the portal's origins to frame the live class (CSP frame-ancestors) and serves the portal SDK files (JS, TS, TSX, JSX) to developers.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'embed-frame-and-sdk',
  code: 'B4-102',
  group: 'integration2',
  order: 353,
  who: ['admin'],
  st: 'P',
  limit:
    'SDK files have been syntax-checked (JS, TS) but not compiled or run inside the real portal; the TSX/JSX wrappers are unverified in a browser',
  name: 'Portal embedding: allowed frame origins and SDK file delivery',
  summary:
    'When LC_ORIGINS lists the portal’s origins, responses carry frame-ancestors for exactly those origins (and drop the blanket frame deny); otherwise embedding stays off. The embedded page accepts a sign-in token by postMessage only from those origins. The SDK (vanilla JS custom element, TypeScript types, React TSX and JSX components, server token helper) is listed and downloadable from here.',
  actions: [
    get('Embedding status', '/api/v1/b4/embed/status', tbl('files', 'file|SDK file', 'bytes|Bytes'), {
      auto: true,
      note: 'verdict',
    }),
  ],
  init(ctx) {
    const dir = path.join(ctx.cfg.root, 'integration', 'portal-sdk');
    const origins = ctx.cfg.allowedOrigins;
    const on = origins.length > 0;
    if (on) {
      delete ctx.secHeaders['x-frame-options'];
      ctx.secHeaders['content-security-policy'] =
        String(ctx.secHeaders['content-security-policy'] || "default-src 'self'").replace(
          /;?\s*frame-ancestors[^;]*/g,
          '',
        ) + `; frame-ancestors 'self' ${origins.join(' ')}`;
    }
    const list = () =>
      fs.existsSync(dir)
        ? fs
            .readdirSync(dir)
            .filter(f => /\.(js|ts|tsx|jsx|md|json)$/.test(f))
            .map(file => ({ file, bytes: fs.statSync(path.join(dir, file)).size }))
        : [];
    ctx.route('GET', '/api/v1/b4/embed/config', { public: true }, () => ({ enabled: on, origins }));
    ctx.route('GET', '/api/v1/b4/embed/status', { need: 'admin' }, () => ({
      enabled: on,
      origins,
      files: list(),
      verdict: on
        ? `Framing allowed for ${origins.length} origin(s).`
        : 'Embedding is off: set LC_ORIGINS to the portal origin(s) to allow framing.',
    }));
    ctx.route('GET', '/api/v1/b4/embed/sdk/:file', { need: 'admin' }, r => {
      const f = r.params.file;
      ctx.kit.need(/^[A-Za-z0-9._-]+$/.test(f) && list().some(x => x.file === f), 404, 'sdk_file_not_found');
      return {
        __raw: {
          status: 200,
          body: fs.readFileSync(path.join(dir, f)),
          headers: { 'content-type': 'text/plain; charset=utf-8' },
        },
      };
    });
  },
});
