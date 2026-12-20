// B10-023: renders any page of a shared PDF as an image on the server so phones and browsers without a PDF viewer can follow the presentation (LC-155, LC-157).
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { multi, sget } from '../../../lib/b10.js';
import { pageCount } from './b10-022-slide-converter.js';
const render = (pdf, n, out, dpi) =>
  new Promise((ok, no) =>
    execFile(
      'pdftoppm',
      ['-f', String(n), '-l', String(n), '-r', String(dpi), '-png', '-singlefile', pdf, out],
      { timeout: 60000 },
      e => (e ? no(e) : ok()),
    ),
  );
export default multi({
  id: 'slide-page-renderer',
  code: 'B10-023',
  group: 'content10',
  order: 4023,
  scope: 'session',
  who: ['member'],
  st: 'B',
  closes: {
    'LC-155': [
      'B',
      'PDF presentations stay page-synchronised on every browser: where the browser has no inline PDF viewer the page is shown as a server-rendered image',
    ],
    'LC-157': [
      'B',
      'A server-side page renderer (PNG) is the presentation viewer for PDFs, independent of browser plug-ins and usable under the annotation layer',
    ],
  },
  name: 'Slide page renderer: server-rendered PNG of any PDF page for phones and browsers without a PDF viewer',
  summary:
    "Members request page N of a published PDF material of their class (the page the trainer has synchronised). The server renders it with poppler at 110 dpi, caches the PNG next to the material, and returns it with the page count in a header. The classroom panel uses this automatically when the browser reports no built-in PDF viewer (most phones), so the shared slide and the trainer's page changes work everywhere, and annotations can be drawn over the image. Only published materials of the same class can be rendered; the page number is validated against the real page count.",
  actions: [
    sget(
      'Page info',
      '/api/v1/sessions/:sid/b10/presentation/:mid/info',
      { type: 'kv' },
      { who: ['member'], fields: [{ name: 'mid', label: 'Material', type: 'text' }] },
    ),
  ],
  routes(ctx) {
    const ok = (r, mid) => {
      const m = ctx.db.t('materials').get(mid);
      if (!m || m.sessionId !== r.session.id || m.status !== 'published')
        throw new ctx.HttpError(404, 'material_not_found');
      const v = m.versions.at(-1);
      if (v.ext !== 'pdf') throw new ctx.HttpError(415, 'only_pdf');
      if (m.audience && m.audience !== 'all' && !ctx.rbac.isStaff(r))
        throw new ctx.HttpError(403, 'not_for_you');
      return { m, v, file: ctx.matDir(m.id, v.v) };
    };
    ctx.route('GET', '/api/v1/sessions/:sid/b10/presentation/:mid/info', { need: 'member' }, async r => {
      const { v, file } = ok(r, r.params.mid);
      return { pages: v.pages || (await pageCount(file)), sha256: v.sha256 };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/b10/presentation/:mid/page/:n', { need: 'member' }, async r => {
      const { m, v, file } = ok(r, r.params.mid);
      const n = Number(r.params.n);
      const pages = v.pages || (await pageCount(file));
      if (!Number.isInteger(n) || n < 1 || n > pages)
        throw new ctx.HttpError(404, 'page_out_of_range', { pages });
      const dpi = Math.min(200, Math.max(60, Number(r.query.dpi) || 110));
      const dir = path.join(ctx.cfg.dataDir, 'slides', m.id, String(v.v));
      fs.mkdirSync(dir, { recursive: true });
      const png = path.join(dir, `p${n}-${dpi}.png`);
      if (!fs.existsSync(png)) {
        try {
          await render(file, n, png.replace(/\.png$/, ''), dpi);
        } catch {
          throw new ctx.HttpError(502, 'render_failed');
        }
      }
      return {
        __raw: {
          body: fs.readFileSync(png),
          headers: {
            'content-type': 'image/png',
            'x-page-count': String(pages),
            'cache-control': 'private, max-age=300',
          },
        },
      };
    });
  },
});
