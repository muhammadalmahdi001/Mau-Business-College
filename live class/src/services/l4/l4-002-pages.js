// L4-002: pages. Add, copy, rename, delete and reorder pages; each page has a background (plain, squared, graph paper, lined,
// dots, isometric dots, dark chalkboard), a board scale (pixels per centimetre) used by rulers and dimension lines, an optional
// snap grid, and private trainer notes that learners never receive.
import { l4Service, wbState, pageOf, metaOf, sceneOf, remember, PAGE_LIMIT } from '../../lib/l4.js';
import { opsFromScene } from '../../../frontend/js/room/board/lib/scene.js';
import { pageSummary, metaView } from './l4-001-board-engine.js';

export const BACKGROUNDS = ['plain', 'grid', 'graph', 'lined', 'dots', 'isodots'];
export default l4Service({
  id: 'l4-pages',
  code: 'L4-002',
  order: 7202,
  text: 'Pages: add, copy, rename, delete, reorder; background paper, board scale, snap grid, dark board, private trainer notes',
  routes(ctx) {
    const announce = (r, s) =>
      ctx.rt.publish(r.session.id, 'wb.page', {
        current: s.current,
        pages: s.pages.map(x => x.id),
        summary: pageSummary(s, false),
      });
    const nextId = s => {
      let i = s.pages.length + 1;
      while (s.pages.some(p => p.id === 'p' + i)) i++;
      return 'p' + i;
    };
    ctx.route('POST', '/api/v1/sessions/:sid/l4/pages', { need: 'staff', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        copyFrom: 'str:1..20?',
        name: 'str:1..60?',
        bg: `enum:${BACKGROUNDS.join('|')}?`,
        goto: 'bool?',
      });
      const s = wbState(ctx, r.session.id);
      if (s.pages.length >= PAGE_LIMIT) throw new ctx.HttpError(400, 'too_many_pages');
      const id = nextId(s);
      const page = { id, ops: [] };
      const meta = metaOf(s, id);
      if (b.copyFrom) {
        const src = s.pages.find(p => p.id === b.copyFrom);
        if (!src) throw new ctx.HttpError(404, 'page_not_found');
        const ts = Date.now();
        page.ops = opsFromScene(sceneOf(src)).map(o => ({ ...o, ts, v: ++s.version, by: o.o.by }));
        Object.assign(meta, { ...metaOf(s, src.id), notes: '' });
      }
      if (b.name) meta.name = b.name;
      if (b.bg) meta.bg = b.bg;
      s.pages.push(page);
      remember(page, sceneOf(page));
      if (b.goto !== false) s.current = id;
      s.version++;
      ctx.save();
      announce(r, s);
      return { page: id, pages: pageSummary(s, true) };
    });
    ctx.route('PATCH', '/api/v1/sessions/:sid/l4/pages/:pid', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, {
        name: 'str:0..60?',
        bg: `enum:${BACKGROUNDS.join('|')}?`,
        notes: 'str:0..4000?',
        ppu: 'num:1..400?',
        unit: 'enum:cm|mm|in|px?',
        snap: 'num:0..200?',
        dark: 'bool?',
      });
      const s = wbState(ctx, r.session.id);
      if (!s.pages.some(p => p.id === r.params.pid)) throw new ctx.HttpError(404, 'page_not_found');
      const m = metaOf(s, r.params.pid);
      if (r.body?.name === '') m.name = '';
      if (b.name !== undefined) m.name = b.name;
      if (b.bg) m.bg = b.bg;
      if (b.notes !== undefined) m.notes = b.notes;
      if (r.body?.notes === '') m.notes = '';
      if (b.ppu || b.unit) m.scale = { ppu: b.ppu ?? m.scale.ppu, unit: b.unit ?? m.scale.unit };
      if (b.snap !== undefined) m.snap = b.snap;
      if (b.dark !== undefined) m.dark = b.dark;
      s.version++;
      ctx.save();
      ctx.rt.publish(r.session.id, 'wb.meta', {
        page: r.params.pid,
        meta: metaView(s, r.params.pid, false),
        summary: pageSummary(s, false),
      });
      ctx.rt.publish(
        r.session.id,
        'wb.meta.staff',
        { page: r.params.pid, meta: metaView(s, r.params.pid, true) },
        { staffOnly: true },
      );
      return { meta: metaView(s, r.params.pid, true) };
    });
    ctx.route('DELETE', '/api/v1/sessions/:sid/l4/pages/:pid', { need: 'staff' }, r => {
      const s = wbState(ctx, r.session.id);
      if (s.pages.length < 2) throw new ctx.HttpError(409, 'last_page');
      const i = s.pages.findIndex(p => p.id === r.params.pid);
      if (i < 0) throw new ctx.HttpError(404, 'page_not_found');
      const gone = s.pages[i];
      ctx.db.t('wb_snapshots').insert({
        sessionId: r.session.id,
        page: gone.id,
        ops: gone.ops.slice(),
        version: s.version,
        reason: 'pre_delete',
        by: r.user.id,
        ts: Date.now(),
      });
      s.pages.splice(i, 1);
      delete s.meta[gone.id];
      if (s.current === gone.id) s.current = s.pages[Math.min(i, s.pages.length - 1)].id;
      s.version++;
      ctx.save();
      ctx.log.audit(r, 'whiteboard.page_deleted', { page: gone.id });
      announce(r, s);
      return { current: s.current, pages: pageSummary(s, true) };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l4/pages/reorder', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { order: 'arr:1..40' });
      const s = wbState(ctx, r.session.id);
      const ids = s.pages.map(p => p.id);
      if (
        b.order.length !== ids.length ||
        !b.order.every(x => ids.includes(x)) ||
        new Set(b.order).size !== ids.length
      )
        throw new ctx.HttpError(400, 'order_invalid');
      s.pages = b.order.map(id => s.pages.find(p => p.id === id));
      s.version++;
      ctx.save();
      announce(r, s);
      return { pages: pageSummary(s, true) };
    });
    // the pages' summaries with notes flags: used by the page strip
    ctx.route('GET', '/api/v1/sessions/:sid/l4/pages', { need: 'member' }, r => {
      const s = wbState(ctx, r.session.id);
      return { current: s.current, pages: pageSummary(s, ctx.rbac.isStaff(r)) };
    });
    void pageOf;
  },
});
