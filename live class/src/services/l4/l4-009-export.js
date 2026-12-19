// L4-009: take the board home. One page or the whole lesson as a vector PDF (print-ready handout, pictures and formulas included) or
// an SVG. Learners can download only while the trainer allows it; trainer notes are never in the file.
import { l4Service, wbState, sceneOf, metaOf, objectsOf } from '../../lib/l4.js';
import { PdfDoc } from '../../lib/l4-pdf.js';
import { primsOf, boundsOfMany, FRAME, setResolver } from '../../../frontend/js/room/board/lib/scene.js';
import { sceneToSvg, backgroundPrims } from '../../../frontend/js/room/board/lib/svg.js';

// The world rectangle to print: the 960 x 540 frame, grown to cover anything drawn outside it.
export function exportBox(objs) {
  const f = { x: 0, y: 0, w: FRAME.w, h: FRAME.h };
  if (!objs.length) return f;
  const b = boundsOfMany(objs);
  if (b.x >= -10 && b.y >= -10 && b.x2 <= f.w + 10 && b.y2 <= f.h + 10) return f;
  const x = Math.min(0, b.x - 24),
    y = Math.min(0, b.y - 24),
    x2 = Math.max(f.w, b.x2 + 24),
    y2 = Math.max(f.h, b.y2 + 24);
  return { x, y, w: x2 - x, h: y2 - y };
}
export function buildPdf(ctx, sid, s, pageIds, { dark = false } = {}) {
  const doc = new PdfDoc();
  for (const id of pageIds) {
    const page = s.pages.find(p => p.id === id);
    if (!page) continue;
    const m = metaOf(s, id);
    const scn = sceneOf(page);
    setResolver(oid => scn.map[oid] || null);
    const objs = objectsOf(scn).filter(o => !o.hidden && o.state !== 'pending');
    const box = exportBox(objs);
    const prims = [...backgroundPrims(m.bg, box, dark || m.dark), ...objs.flatMap(o => primsOf(o))];
    doc.addPage({
      prims,
      box,
      bg: dark || m.dark ? '#16241f' : '#ffffff',
      resolveImage: src => (src.startsWith('asset:') ? ctx.assetBytes?.(sid, src.slice(6)) : null),
    });
  }
  return doc.toBuffer();
}
export default l4Service({
  id: 'l4-export',
  code: 'L4-009',
  order: 7209,
  text: 'Export: vector PDF (all pages or one) and SVG with paper pattern and pictures, trainer notes never included, learner download switch',
  routes(ctx) {
    ctx.route('PUT', '/api/v1/sessions/:sid/l4/export/allow', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { learners: 'bool' });
      wbState(ctx, r.session.id).exportLearners = b.learners;
      ctx.save();
      ctx.rt.publish(r.session.id, 'wb.export', { learners: b.learners });
      return { learners: b.learners };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l4/export', { need: 'member' }, r => {
      const s = wbState(ctx, r.session.id);
      const staff = ctx.rbac.isStaff(r);
      if (!staff && s.exportLearners === false) throw new ctx.HttpError(403, 'export_not_allowed');
      const fmt = r.query.format === 'svg' ? 'svg' : 'pdf';
      const ids = r.query.page && r.query.page !== 'all' ? [r.query.page] : s.pages.map(p => p.id);
      if (!ids.every(id => s.pages.some(p => p.id === id))) throw new ctx.HttpError(404, 'page_not_found');
      const dark = r.query.dark === '1';
      ctx.log.audit(r, 'whiteboard.exported', { pages: ids.length, fmt });
      if (fmt === 'svg') {
        if (ids.length !== 1) throw new ctx.HttpError(400, 'svg_is_one_page');
        const page = s.pages.find(p => p.id === ids[0]);
        const objs = objectsOf(sceneOf(page)).filter(o => o.state !== 'pending');
        const sc = { order: objs.map(o => o.id), map: Object.fromEntries(objs.map(o => [o.id, o])) };
        const svg = sceneToSvg(sc, {
          box: exportBox(objs),
          background: metaOf(s, ids[0]).bg,
          dark: dark || metaOf(s, ids[0]).dark,
          assetHref: src =>
            src.startsWith('asset:') ? `/api/v1/sessions/${r.session.id}/l4/assets/${src.slice(6)}` : null,
        });
        return {
          __raw: {
            body: svg,
            headers: {
              'content-type': 'image/svg+xml',
              'content-disposition': `attachment; filename="board-${ids[0]}.svg"`,
              'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'",
            },
          },
        };
      }
      return {
        __raw: {
          body: buildPdf(ctx, r.session.id, s, ids, { dark }),
          headers: {
            'content-type': 'application/pdf',
            'content-disposition': `attachment; filename="board-${ids.length > 1 ? 'all-pages' : ids[0]}.pdf"`,
          },
        },
      };
    });
  },
});
