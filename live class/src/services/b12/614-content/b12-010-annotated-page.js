// B12-010 (LC-169): collaborative annotation over a document page. Joins two existing pieces: the server-rendered PDF page (B10-023, poppler) and the layered annotations (B9-135). The server returns one flattened SVG (page image + every annotation this person may see) and the browser module draws the live overlay on the same page image.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { multi, sget } from '../../../lib/b12.js';
import { pageCount } from '../../b10/416-content/b10-022-slide-converter.js';
const render = (pdf, n, out, dpi) =>
  new Promise((ok, no) =>
    execFile(
      'pdftoppm',
      ['-f', String(n), '-l', String(n), '-r', String(dpi), '-png', '-singlefile', pdf, out],
      { timeout: 60000 },
      e => (e ? no(e) : ok()),
    ),
  );
export const pngSize = buf =>
  buf.length > 24 && buf.readUInt32BE(0) === 0x89504e47
    ? { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
    : null;
export default multi({
  id: 'annotated-page',
  code: 'B12-010',
  group: 'content12',
  order: 6010,
  scope: 'session',
  who: ['member'],
  st: 'K',
  liveGlobal: 'live/b12-annotated-page.js',
  closes: {
    'LC-169': [
      'K',
      'Collaborative document annotation: a PDF page is rendered on the server and annotation layers (trainer, class, private) are drawn over it; the server composite (one SVG with the page and every annotation the person may see) is tested; the live browser overlay module is written and wired but has not been run in a browser here',
    ],
  },
  name: 'Annotated page: PDF page with trainer, class and private annotations',
  limit:
    'The server composite is tested; the browser overlay module (frontend/js/live/b12-annotated-page.js) has not been run in a browser in this environment.',
  summary:
    'Open page N of a published PDF of the class with the annotations you are allowed to see drawn on it. “Download” returns one SVG file with the page picture and the highlights, notes and ink strokes of the trainer layer, the class layer and your own private layer, ready to save or print. In the classroom the same page is shown with a live overlay where you can drag to add a highlight.',
  actions: [
    sget(
      'Annotated page (SVG)',
      '/api/v1/sessions/:sid/b12/annotated/:mid/page/:n',
      { type: 'kv' },
      {
        who: ['member'],
        fields: [
          { name: 'mid', label: 'File', type: 'text' },
          { name: 'n', label: 'Page', type: 'number' },
        ],
      },
    ),
  ],
  routes(ctx) {
    const find = (r, mid) => {
      const m = ctx.db.t('materials').get(mid);
      if (!m || m.sessionId !== r.session.id || m.status !== 'published')
        throw new ctx.HttpError(404, 'material_not_found');
      const v = m.versions.at(-1);
      if (v.ext !== 'pdf') throw new ctx.HttpError(415, 'only_pdf');
      if (m.audience && m.audience !== 'all' && !ctx.rbac.isStaff(r))
        throw new ctx.HttpError(403, 'not_for_you');
      return { m, v, file: ctx.matDir(m.id, v.v) };
    };
    ctx.route('GET', '/api/v1/sessions/:sid/b12/annotated/:mid/page/:n', { need: 'access' }, async r => {
      const { m, v, file } = find(r, r.params.mid);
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
      const buf = fs.readFileSync(png);
      const sz = pngSize(buf);
      if (!sz) throw new ctx.HttpError(502, 'render_failed');
      const route = ctx.routeTable.find(x => x.method === 'GET' && x.p === '/api/v1/b9/cap/annotations/svg');
      const o = await route.handler({
        ...r,
        query: { materialId: m.id, page: String(n), width: String(sz.w), height: String(sz.h) },
      });
      const overlay = /<svg[^>]*>([\s\S]*)<\/svg>$/.exec(o.__raw.body)?.[1] || '';
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${sz.w}" height="${sz.h}" viewBox="0 0 ${sz.w} ${sz.h}"><image x="0" y="0" width="${sz.w}" height="${sz.h}" xlink:href="data:image/png;base64,${buf.toString('base64')}"/>${overlay}</svg>`;
      return {
        __raw: {
          body: svg,
          headers: {
            'content-type': 'image/svg+xml; charset=utf-8',
            'content-disposition': `attachment; filename="page-${n}-annotated.svg"`,
            'x-page-count': String(pages),
            'cache-control': 'private, no-store',
          },
        },
      };
    });
  },
});
