// L4-012: learners at the board. A learner asks for a turn; the trainer grants drawing rights to that one person for a set time and
// the right ends by itself. Learner sticky notes wait for the trainer to approve or reject them.
import { l4Service, wbState, sceneOf, pushOps } from '../../lib/l4.js';

export default l4Service({
  id: 'l4-turns',
  code: 'L4-012',
  order: 7212,
  text: 'Learner turns at the board: ask for a turn, timed grant that expires by itself, revoke; learner sticky notes approved or rejected by the trainer',
  routes(ctx) {
    const expiries = new Map();
    const broadcastPerm = (sid, s) => ctx.rt.publish(sid, 'wb.permissions', { open: s.open, allow: s.allow });
    const queueView = (ctx2, s) =>
      (s.turns.queue || []).map(q => ({ userId: q.userId, name: q.name, at: q.at }));
    const revoke = (sid, uid) => {
      const s = wbState(ctx, sid);
      s.allow = s.allow.filter(x => x !== uid);
      clearTimeout(expiries.get(sid + ':' + uid));
      expiries.delete(sid + ':' + uid);
      if (s.turns.grants) delete s.turns.grants[uid];
      ctx.save();
      broadcastPerm(sid, s);
      ctx.rt.publish(sid, 'wb.turn.ended', { userId: uid });
    };
    ctx.route('POST', '/api/v1/sessions/:sid/l4/turn/request', { need: 'member' }, r => {
      if (ctx.rbac.isStaff(r)) throw new ctx.HttpError(400, 'staff_do_not_need_a_turn');
      const s = wbState(ctx, r.session.id);
      s.turns.queue ||= [];
      if (s.allow.includes(r.user.id) || s.open) return { queued: false, reason: 'already_allowed' };
      if (!s.turns.queue.some(q => q.userId === r.user.id))
        s.turns.queue.push({
          userId: r.user.id,
          name: r.member?.displayName || ctx.kit.userName(r.user.id),
          at: Date.now(),
        });
      if (s.turns.queue.length > 60) s.turns.queue.shift();
      ctx.save();
      ctx.rt.publish(r.session.id, 'wb.turn.queue', { queue: queueView(ctx, s) }, { staffOnly: true });
      return { queued: true, position: s.turns.queue.findIndex(q => q.userId === r.user.id) + 1 };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/l4/turn', { need: 'teaching' }, r => {
      const s = wbState(ctx, r.session.id);
      return { queue: queueView(ctx, s), grants: s.turns.grants || {} };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l4/turn/grant', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { userId: 'str:1..60', seconds: 'num:10..3600' });
      const m = ctx.seats.memberAny(r.session.id, b.userId);
      if (!m || !ctx.seats.HOLD.includes(m.state)) throw new ctx.HttpError(409, 'learner_not_in_class');
      const s = wbState(ctx, r.session.id);
      if (!s.allow.includes(b.userId)) s.allow.push(b.userId);
      s.turns.queue = (s.turns.queue || []).filter(q => q.userId !== b.userId);
      const until = Date.now() + Math.round(b.seconds) * 1000;
      (s.turns.grants ||= {})[b.userId] = until;
      clearTimeout(expiries.get(r.session.id + ':' + b.userId));
      const t = setTimeout(() => revoke(r.session.id, b.userId), Math.round(b.seconds) * 1000 + 20);
      t.unref?.();
      expiries.set(r.session.id + ':' + b.userId, t);
      ctx.save();
      broadcastPerm(r.session.id, s);
      ctx.rt.publish(r.session.id, 'wb.turn.granted', { userId: b.userId, until });
      ctx.rt.publish(r.session.id, 'wb.turn.queue', { queue: queueView(ctx, s) }, { staffOnly: true });
      ctx.log.audit(r, 'board.turn_granted', { to: b.userId, seconds: b.seconds });
      return { until };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l4/turn/revoke', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { userId: 'str:1..60' });
      revoke(r.session.id, b.userId);
      return { ok: true };
    });
    // a grant that was running when the server restarted must still end
    ctx.bus.on?.('session.state', ({ session, to }) => {
      if (['ended', 'cancelled', 'archived'].includes(to))
        for (const k of [...expiries.keys()])
          if (k.startsWith(session.id + ':')) {
            clearTimeout(expiries.get(k));
            expiries.delete(k);
          }
    });

    ctx.route('PUT', '/api/v1/sessions/:sid/l4/sticky/settings', { need: 'teaching' }, r => {
      const b = ctx.validate(r.body, { approve: 'bool?', allow: 'bool?' });
      const s = wbState(ctx, r.session.id);
      if (b.approve !== undefined) s.stickyApprove = b.approve;
      if (b.allow !== undefined) s.stickies = b.allow;
      ctx.save();
      return { approve: s.stickyApprove !== false, allow: s.stickies !== false };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/l4/sticky/:oid/:decision', { need: 'teaching' }, r => {
      if (!['approve', 'reject'].includes(r.params.decision)) throw new ctx.HttpError(404, 'not_found');
      const b = ctx.validate(r.body, { page: 'str:1..20' });
      const s = wbState(ctx, r.session.id);
      const page = s.pages.find(p => p.id === b.page);
      if (!page) throw new ctx.HttpError(404, 'page_not_found');
      const o = sceneOf(page).map[r.params.oid];
      if (!o || o.k !== 'sticky') throw new ctx.HttpError(404, 'note_not_found');
      if (r.params.decision === 'reject') {
        pushOps(ctx, r, s, page, [{ t: 'del', ids: [o.id] }]);
        return { removed: true };
      }
      // everyone sees the note for the first time as a fresh add; the stored state changes quietly
      const { state, ...rest } = o;
      page.ops.push({ t: 'rep', o: rest, ts: Date.now(), by: r.user.id, v: ++s.version });
      // the cache notices the changed log and rebuilds from it
      ctx.rt.publish(r.session.id, 'wb.op', {
        page: page.id,
        op: { t: 'add', o: rest, by: o.by, v: s.version },
        v: s.version,
      });
      ctx.save();
      return { approved: true };
    });
  },
});
