// L4-001: the board engine. The board is a log of operations on objects (add, replace, update, delete, reorder); this service
// validates every operation (kind, numbers, sizes, who owns the object), applies a request atomically, keeps the log compact,
// tells everyone in the room, and lets a device that missed events catch up from a version number.
import {
  l4Service,
  wbState,
  pageOf,
  metaOf,
  sceneOf,
  canDraw,
  pushOps,
  objectsOf,
  PAGE_LIMIT,
} from '../../lib/l4.js';
import { makeWindowLimiter } from '../../lib/l3.js';

export const pageSummary = (s, staff) =>
  s.pages.map(p => ({
    id: p.id,
    name: metaOf(s, p.id).name || '',
    bg: metaOf(s, p.id).bg,
    count: sceneOf(p).order.length,
    ...(staff ? { hasNotes: !!metaOf(s, p.id).notes } : {}),
  }));
export const metaView = (s, id, staff) => {
  const m = metaOf(s, id);
  return {
    name: m.name,
    bg: m.bg,
    dark: !!m.dark,
    snap: m.snap,
    scale: m.scale,
    ...(staff ? { notes: m.notes } : {}),
  };
};
// Objects a person may see: a learner's sticky note that is waiting for approval is visible to its author and the staff only.
export const visibleObjects = (ctx, r, page) =>
  objectsOf(sceneOf(page)).filter(
    o => !(o.state === 'pending' && !ctx.rbac.isStaff(r) && o.by !== r.user.id),
  );

export default l4Service({
  id: 'l4-board-engine',
  code: 'L4-001',
  order: 7201,
  text: 'Board engine: objects and operations (add, replace, update, delete, reorder, batch) with validation, ownership, atomic apply, compaction, live broadcast and version catch-up',
  routes(ctx) {
    const allow = makeWindowLimiter({ perWindow: 400, windowMs: 10000 });
    const seen = new Map(); // batch ids already applied, so a retry after a dropped connection is not applied twice
    const remembered = (sid, bid) => seen.get(sid + ':' + bid);

    ctx.route('GET', '/api/v1/sessions/:sid/l4/board', { need: 'member' }, r => {
      const s = wbState(ctx, r.session.id);
      const staff = ctx.rbac.isStaff(r);
      const page = pageOf(s, r.query.page || s.current);
      return {
        current: s.current,
        page: page.id,
        pages: pageSummary(s, staff),
        meta: metaView(s, page.id, staff),
        objects: visibleObjects(ctx, r, page),
        version: s.version,
        canDraw: canDraw(ctx, r, s),
        open: s.open,
        allow: s.allow,
        staff,
        now: Date.now(),
      };
    });

    ctx.route('POST', '/api/v1/sessions/:sid/l4/board/ops', { need: 'member' }, r => {
      const b = ctx.validate(r.body, {
        page: 'str:1..20',
        ops: 'arr:1..200',
        batchId: 'str:1..60?',
        cid: 'str:1..40?',
      });
      if (!['live', 'paused'].includes(r.session.status) && !ctx.rbac.isStaff(r))
        throw new ctx.HttpError(409, 'class_not_live');
      if (!allow(r.user.id, b.ops.length)) throw new ctx.HttpError(429, 'too_many_board_changes');
      if (b.batchId) {
        const prev = remembered(r.session.id, r.user.id + b.batchId);
        if (prev) return { ...prev, repeated: true };
      }
      const s = wbState(ctx, r.session.id);
      const page = s.pages.find(p => p.id === b.page);
      if (!page) throw new ctx.HttpError(404, 'page_not_found');
      if (
        !canDraw(ctx, r, s) &&
        !ctx.rbac.isStaff(r) &&
        !b.ops.every(o => o?.t === 'add' && o.o?.k === 'sticky')
      )
        throw new ctx.HttpError(403, 'whiteboard_not_permitted');
      const sticky = s.stickyApprove !== false;
      const done = pushOps(ctx, r, s, page, b.ops, { approve: !sticky, cid: b.cid });
      const stored = done.stored,
        compacted = done.compacted;
      const out = { v: s.version, count: stored.length, compacted };
      if (b.batchId) {
        seen.set(r.session.id + ':' + r.user.id + b.batchId, out);
        if (seen.size > 2000) for (const k of [...seen.keys()].slice(0, 500)) seen.delete(k);
      }
      return out;
    });

    // A device that lost the event stream asks for everything after the version it last saw.
    ctx.route('GET', '/api/v1/sessions/:sid/l4/board/since', { need: 'member' }, r => {
      const s = wbState(ctx, r.session.id);
      const page = pageOf(s, r.query.page || s.current);
      const since = Number(r.query.v) || 0;
      const first = page.ops.length ? page.ops[0].v || 0 : 0;
      if (since < first - 1 && page.ops.length) return { reload: true, version: s.version };
      const ops = page.ops.filter(o => (o.v || 0) > since);
      const staff = ctx.rbac.isStaff(r);
      return {
        reload: false,
        version: s.version,
        ops: staff
          ? ops
          : ops.filter(
              o => !((o.t === 'add' || o.t === 'rep') && o.o?.state === 'pending' && o.by !== r.user.id),
            ),
      };
    });

    ctx.route('GET', '/api/v1/l4/clock', { need: 'any' }, () => ({ now: Date.now() }));
    void PAGE_LIMIT;
  },
});
