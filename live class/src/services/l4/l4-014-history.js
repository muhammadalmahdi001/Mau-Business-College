// L4-014: replay the board. Every change is in the log with its time, so the trainer can scrub back through the lesson (what was on the
// board ten minutes ago, how a diagram was built) and put an earlier moment back on a new page.
import { l4Service, wbState, pushOps, newId, metaOf } from '../../lib/l4.js';
import { sceneFromOps, objectsOf, opsFromScene } from '../../../frontend/js/room/board/lib/scene.js';

export default l4Service({
  id: 'l4-history',
  code: 'L4-014',
  order: 7214,
  text: 'Board history and replay: timeline of changes with who and when, scene at any point, restore an earlier moment onto a new page',
  routes(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/l4/history', { need: 'teaching' }, r => {
      const s = wbState(ctx, r.session.id);
      const page = s.pages.find(p => p.id === (r.query.page || s.current));
      if (!page) throw new ctx.HttpError(404, 'page_not_found');
      const steps = page.ops.map((o, i) => ({
        i,
        v: o.v || 0,
        ts: o.ts || 0,
        by: o.by || null,
        t: o.t,
        kind: o.o?.k || o.t,
        n: o.ids?.length || 1,
      }));
      return {
        page: page.id,
        total: steps.length,
        first: steps[0]?.ts || null,
        last: steps[steps.length - 1]?.ts || null,
        steps,
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l4/history/scene', { need: 'teaching' }, r => {
      const s = wbState(ctx, r.session.id);
      const page = s.pages.find(p => p.id === (r.query.page || s.current));
      if (!page) throw new ctx.HttpError(404, 'page_not_found');
      const upto = Math.max(0, Math.min(page.ops.length, Number(r.query.i ?? page.ops.length)));
      return {
        page: page.id,
        upto,
        objects: objectsOf(sceneFromOps(page.ops.slice(0, upto), { trusted: true })),
      };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l4/history/restore', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, { page: 'str:1..20', upto: 'num:0..100000', name: 'str:1..60?' });
      const s = wbState(ctx, r.session.id);
      const src = s.pages.find(p => p.id === b.page);
      if (!src) throw new ctx.HttpError(404, 'page_not_found');
      if (s.pages.length >= 40) throw new ctx.HttpError(400, 'too_many_pages');
      let i = s.pages.length + 1;
      while (s.pages.some(p => p.id === 'p' + i)) i++;
      const id = 'p' + i;
      const ts = Date.now();
      const scene = sceneFromOps(src.ops.slice(0, Math.min(src.ops.length, Math.round(b.upto))), {
        trusted: true,
      });
      const np = { id, ops: opsFromScene(scene).map(o => ({ ...o, ts, v: ++s.version, by: o.o.by })) };
      s.pages.push(np);
      Object.assign(metaOf(s, id), { ...metaOf(s, src.id), notes: '', name: b.name || 'Earlier moment' });
      ctx.save();
      ctx.rt.publish(r.session.id, 'wb.page', { current: s.current, pages: s.pages.map(x => x.id) });
      void pushOps;
      void newId;
      return { page: id, count: np.ops.length };
    });
  },
});
