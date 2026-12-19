// Helpers for batch L4 (the teacher's board and tools). Not a feature: no routes here.
// Every L4 service owns exactly one feature code, like the L2/L3 services.
import {
  newScene,
  applyOp,
  cloneScene,
  sceneFromOps,
  opsFromScene,
  objectsOf,
  OP_TYPES,
  SceneError,
  cleanObject,
  LEGACY,
} from '../../frontend/js/room/board/lib/scene.js';
// importing the libraries registers their kinds, so the server can draw every object the browser can
import '../../frontend/js/room/board/lib/solids.js';
import '../../frontend/js/room/board/lib/plane.js';
import '../../frontend/js/room/board/lib/graphs.js';
import '../../frontend/js/room/board/lib/mathlayout.js';
import '../../frontend/js/room/board/lib/extras.js';

export const l4t = ctx => name => ctx.db.t('l4_' + name);
export function l4Service({ id, code, order, text, st = 'B', limit, routes, init }) {
  return {
    id,
    order,
    group: 'l4',
    codes: { [code]: limit ? [st, text, limit] : [st, text] },
    init(ctx) {
      routes?.(ctx, l4t(ctx));
      init?.(ctx, l4t(ctx));
    },
  };
}

export const PAGE_LIMIT = 40;
export const OPS_SOFT_LIMIT = 4000; // above this the log is compacted into one add per object
export const STAFF_ONLY_KINDS = new Set(['timer']);
export const MAX_OBJECTS = 3000;
export const BATCH_MAX = 200;

// The shared whiteboard state of a session (same record the older whiteboard routes use).
export const wbState = (ctx, sid) => {
  const s = ctx.sstate(sid, 'wb', () => ({
    pages: [{ id: 'p1', ops: [] }],
    current: 'p1',
    open: false,
    allow: [],
    version: 0,
  }));
  s.meta ||= {};
  s.turns ||= {};
  return s;
};
export const pageOf = (s, id) => s.pages.find(p => p.id === id) || s.pages[0];
export const metaOf = (s, id) =>
  (s.meta[id] ||= {
    name: '',
    bg: 'plain',
    notes: '',
    scale: { ppu: 37.8, unit: 'cm' },
    snap: 0,
    dark: false,
  });
const cache = new WeakMap();
// The scene of a page, kept up to date as ops arrive; rebuilt if the log was changed behind its back (clear, restore, old route).
export function sceneOf(page) {
  let c = cache.get(page.ops);
  if (!c || c.n !== page.ops.length || c.ref !== page.ops[page.ops.length - 1]) {
    c = {
      scene: sceneFromOps(page.ops, { trusted: true }),
      n: page.ops.length,
      ref: page.ops[page.ops.length - 1],
    };
    cache.set(page.ops, c);
  }
  return c.scene;
}
export function remember(page, scene) {
  cache.set(page.ops, { scene, n: page.ops.length, ref: page.ops[page.ops.length - 1] });
}
export const canDraw = (ctx, r, s) => ctx.rbac.isStaff(r) || s.open || s.allow.includes(r.user.id);

// May this person change this object? Staff may change anything not locked by another staff member; learners only their own, unlocked objects.
export const mayChange = (ctx, r, o) => !!o && (ctx.rbac.isStaff(r) ? true : o.by === r.user.id && !o.lock);

// Validates and applies ops from one request atomically. Returns { stored, scene, added, removed } or throws HttpError.
export function applyBoardOps(ctx, r, s, page, ops, { approve = false } = {}) {
  const HttpError = ctx.HttpError;
  if (!Array.isArray(ops) || !ops.length || ops.length > BATCH_MAX) throw new HttpError(400, 'ops_invalid');
  const staff = ctx.rbac.isStaff(r);
  const scene = cloneScene(sceneOf(page));
  const stored = [];
  const now = Date.now();
  const flat = [];
  for (const op of ops) {
    if (!op || typeof op !== 'object' || !OP_TYPES.has(op.t)) throw new HttpError(400, 'op_type_invalid');
    if (op.t === 'batch') {
      if (!Array.isArray(op.ops) || op.ops.length > BATCH_MAX) throw new HttpError(400, 'batch_too_large');
      for (const x of op.ops) {
        if (!x || x.t === 'batch' || !OP_TYPES.has(x.t)) throw new HttpError(400, 'op_type_invalid');
        flat.push(x);
      }
    } else flat.push(op);
  }
  if (flat.length > BATCH_MAX) throw new HttpError(400, 'batch_too_large');
  for (const op of flat) {
    try {
      if (LEGACY.has(op.t)) {
        if (!staff && !canDraw(ctx, r, s)) throw new HttpError(403, 'whiteboard_not_permitted');
        const sop = { ...op, by: r.user.id, ts: now, v: ++s.version };
        applyOp(scene, sop, { trusted: false });
        stored.push(sop);
        continue;
      }
      if (op.t === 'add' || op.t === 'rep') {
        const o = { ...(op.o || {}), by: undefined };
        if (op.t === 'rep') {
          const old = scene.map[o.id];
          if (!old) throw new SceneError('object_missing');
          if (!mayChange(ctx, r, old)) throw new HttpError(403, 'not_your_object');
          o.by = old.by;
          if (!staff) delete o.lock;
        } else {
          o.by = r.user.id;
          o.ts = now;
          if (!staff) {
            if (STAFF_ONLY_KINDS.has(o.k)) throw new HttpError(403, 'staff_only_tool');
            delete o.lock;
            if (o.k === 'sticky' && !approve) o.state = 'pending';
          }
        }
        if (!staff && !canDraw(ctx, r, s)) {
          // a learner who may not draw can still put a sticky note on the board (it waits for approval)
          if (!(o.k === 'sticky' && s.stickies !== false))
            throw new HttpError(403, 'whiteboard_not_permitted');
          o.state = 'pending';
        }
        if (Object.keys(scene.map).length >= MAX_OBJECTS && op.t === 'add')
          throw new HttpError(413, 'page_full');
        const sop = {
          t: op.t,
          o: cleanObject(o),
          ts: now,
          by: r.user.id,
          v: ++s.version,
          ...(op.t === 'add' && op.at >= 0 ? { at: op.at } : {}),
        };
        if (op.t === 'add' && scene.map[sop.o.id]) throw new HttpError(409, 'id_taken');
        applyOp(scene, sop, { trusted: true });
        stored.push(sop);
      } else if (op.t === 'upd' || op.t === 'del' || op.t === 'z') {
        const ids = op.t === 'upd' ? [op.id] : op.ids || [op.id];
        if (!Array.isArray(ids) || ids.length > BATCH_MAX || ids.some(x => typeof x !== 'string'))
          throw new HttpError(400, 'ids_invalid');
        for (const id of ids) {
          const old = scene.map[id];
          if (old && !mayChange(ctx, r, old)) throw new HttpError(403, 'not_your_object');
        }
        const body =
          op.t === 'upd'
            ? { t: 'upd', id: op.id, p: op.p && typeof op.p === 'object' ? op.p : {} }
            : op.t === 'del'
              ? { t: 'del', ids }
              : { t: 'z', ids, to: ['front', 'back', 'up', 'down'].includes(op.to) ? op.to : 'front' };
        if (body.t === 'upd') {
          for (const f of Object.keys(body.p))
            if (['id', 'k', 'by', 'ts', 'state'].includes(f) || (f === 'lock' && !staff)) delete body.p[f];
        }
        const sop = { ...body, ts: now, by: r.user.id, v: ++s.version };
        applyOp(scene, sop, { trusted: false });
        stored.push(sop);
      } else throw new HttpError(400, 'op_type_invalid');
    } catch (e) {
      if (e instanceof SceneError) throw new HttpError(400, e.code);
      throw e;
    }
  }
  return { stored, scene };
}

// Re-writes a long log as one add per object; the picture is unchanged.
export function compactPage(page, s) {
  const scene = sceneOf(page);
  const ts = Date.now();
  page.ops = opsFromScene(scene).map(o => ({ ...o, ts, v: ++s.version, by: o.o.by }));
  remember(page, scene);
  return page.ops.length;
}
export { objectsOf, sceneFromOps, SceneError };

// Who is in the class right now (learners holding a seat), with names.
export function presentLearners(ctx, sid) {
  return ctx.db
    .t('memberships')
    .where(m => m.sessionId === sid && ctx.seats.HOLD.includes(m.state) && m.role === 'student')
    .map(m => ({ userId: m.userId, name: m.displayName || ctx.kit.userName(m.userId) }));
}

const staffRel = c => ['lead', 'co', 'admin'].includes(c.relation);
// Validate, apply, store, broadcast and save: the one way every L4 service changes a board page.
export function pushOps(ctx, r, s, page, ops, opts = {}) {
  const { stored, scene } = applyBoardOps(ctx, r, s, page, ops, opts);
  page.ops.push(...stored);
  remember(page, scene);
  for (const op of stored) {
    const pending = (op.t === 'add' || op.t === 'rep') && op.o.state === 'pending';
    const msg = { page: page.id, op, v: op.v, cid: opts.cid || null };
    if (pending)
      ctx.rt.publish(r.session.id, 'wb.op', msg, { filter: c => staffRel(c) || c.userId === op.by });
    else ctx.rt.publish(r.session.id, 'wb.op', msg);
  }
  let compacted = false;
  if (page.ops.length > OPS_SOFT_LIMIT) {
    compactPage(page, s);
    compacted = true;
    ctx.rt.publish(r.session.id, 'wb.page', {
      current: s.current,
      pages: s.pages.map(x => x.id),
      reload: true,
    });
  }
  ctx.save();
  return { stored, compacted, v: s.version };
}
export { newId } from '../../frontend/js/room/board/lib/scene.js';
