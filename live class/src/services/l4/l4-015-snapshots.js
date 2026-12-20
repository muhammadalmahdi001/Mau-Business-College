// L4-015: take back a mistake. The board keeps a snapshot before every clear, page delete and restore; the trainer can list them and bring one back
// onto its page (the current picture is itself snapshotted first, so a restore can be undone too).
import { l4Service, wbState, sceneOf } from '../../lib/l4.js';
import { sceneFromOps, opsFromScene } from '../../../frontend/js/room/board/lib/scene.js';

export default l4Service({
  id: 'l4-snapshots',
  code: 'L4-015',
  order: 7215,
  text: 'Snapshots: list pre-clear, pre-delete and manual snapshots; restore one onto its page or a new page, snapshotting the current picture first',
  routes(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/l4/snapshots', { need: 'teaching' }, r => ({
      snapshots: ctx.db
        .t('wb_snapshots')
        .where(x => x.sessionId === r.session.id)
        .sort((a, b) => b.ts - a.ts)
        .slice(0, 60)
        .map(x => ({
          id: x.id,
          page: x.page,
          reason: x.reason,
          ts: x.ts,
          objects: sceneFromOps(x.ops || [], { trusted: true }).order.length,
        })),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/l4/snapshots/:id/restore', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { mode: 'enum:replace|newpage?' });
      const snap = ctx.db.t('wb_snapshots').get(r.params.id);
      if (!snap || snap.sessionId !== r.session.id) throw new ctx.HttpError(404, 'snapshot_not_found');
      const s = wbState(ctx, r.session.id);
      const scene = sceneFromOps(snap.ops || [], { trusted: true });
      const ts = Date.now();
      const ops = () => opsFromScene(scene).map(o => ({ ...o, ts, v: ++s.version, by: o.o.by }));
      let page = s.pages.find(p => p.id === snap.page);
      if (b.mode === 'newpage' || !page) {
        let i = s.pages.length + 1;
        while (s.pages.some(p => p.id === 'p' + i)) i++;
        page = { id: 'p' + i, ops: ops() };
        s.pages.push(page);
      } else {
        ctx.db.t('wb_snapshots').insert({
          sessionId: r.session.id,
          page: page.id,
          ops: page.ops.slice(),
          version: s.version,
          reason: 'pre_restore',
          by: r.user.id,
          ts,
        });
        page.ops = ops();
      }
      s.current = page.id;
      s.version++;
      ctx.save();
      ctx.rt.publish(r.session.id, 'wb.page', {
        current: s.current,
        pages: s.pages.map(x => x.id),
        reload: true,
      });
      ctx.log.audit(r, 'whiteboard.restored', { snapshot: snap.id, page: page.id });
      void sceneOf;
      return { page: page.id, objects: scene.order.length };
    });
  },
});
