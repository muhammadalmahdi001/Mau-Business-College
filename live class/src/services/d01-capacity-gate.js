export default {
  id: 'capacity-gate',
  order: 10,
  codes: {
    'LC-001': ['B', 'Hard 21-human limit enforced in backend admit()'],
    'LC-002': ['B', 'One membership per identity regardless of tabs/devices'],
    'LC-006': ['B', 'All human roles (trainer, co, observer, assessor, guest, admin) counted'],
    'LC-010': ['B', 'Limit enforced server-side, not by hiding Join'],
    'LC-086': ['B', 'Admission rejected at capacity (409 session_full) and audited'],
    'LC-085': ['B', 'Occupied/available seats endpoint'],
    'LC-003': ['B', 'Default: one lead + up to 20 others'],
    'LC-490': ['B', 'Configured limits can lower but never exceed hard limit 21'],
    'LC-005': [
      'P',
      'Race-safe via synchronous critical section (single Node process)',
      'Multi-instance deployment needs DB row lock/advisory lock',
    ],
    'LC-087': [
      'P',
      'No stale seat counts: count computed from membership rows at admit time',
      'Same single-process caveat as LC-005',
    ],
    'LC-008': ['B', 'Waiting-room members never hold a seat'],
  },
  init(ctx) {
    const M = () => ctx.db.t('memberships'),
      E = () => ctx.db.t('mevents');
    const HOLD = ['active', 'disconnected', 'suspended'];
    const seats = (ctx.seats = {
      HOLD,
      limit: cls =>
        ctx.largeClass?.limitFor(cls) ??
        Math.max(
          1,
          Math.min(
            ctx.cfg.hardLimit,
            cls?.policy?.maxParticipants ?? ctx.cfg.hardLimit,
            ctx.sysconf?.maxParticipants ?? ctx.cfg.hardLimit,
          ),
        ),
      occupied: sid => M().count(m => m.sessionId === sid && HOLD.includes(m.state)),
      activeMember: (sid, uid) =>
        M().find(m => m.sessionId === sid && m.userId === uid && HOLD.includes(m.state)),
      memberAny: (sid, uid) => M().find(m => m.sessionId === sid && m.userId === uid),
      event(sid, uid, type, o = {}) {
        const e = E().insert({
          sessionId: sid,
          userId: uid,
          type,
          ts: Date.now(),
          actor: o.actor || uid,
          reason: o.reason || null,
          meta: o.meta || null,
        });
        ctx.bus.emit('mevent', e);
        return e;
      },
      setState(m, state, o = {}) {
        const from = m.state;
        M().update(m.id, {
          state,
          ...(state === 'left' || state === 'removed' ? { leftAt: Date.now() } : {}),
          ...(o.patch || {}),
        });
        seats.event(m.sessionId, m.userId, o.type || state, { ...o, meta: { from, ...(o.meta || {}) } });
        ctx.bus.emit('membership', m);
        return m;
      },
      admit(session, cls, user, role, o = {}) {
        let m = seats.memberAny(session.id, user.id);
        if (m && HOLD.includes(m.state)) return { member: m, reused: true };
        const occ = seats.occupied(session.id),
          lim = seats.limit(cls);
        if (occ >= lim) {
          ctx.audit.append({
            type: 'admission.rejected_capacity',
            sessionId: session.id,
            actorId: user.id,
            actorRole: role,
            payload: { occupied: occ, limit: lim },
          });
          throw new ctx.HttpError(409, 'session_full', { occupied: occ, limit: lim });
        }
        if (m)
          seats.setState(m, 'active', {
            actor: o.actor,
            type: 'admitted',
            patch: {
              role,
              displayName: o.displayName ?? m.displayName,
              admittedAt: Date.now(),
              joinedAt: Date.now(),
            },
          });
        else {
          m = M().insert({
            sessionId: session.id,
            userId: user.id,
            role,
            state: 'active',
            displayName: o.displayName || user.name,
            admittedAt: Date.now(),
            joinedAt: Date.now(),
          });
          seats.event(session.id, user.id, 'admitted', { actor: o.actor });
          ctx.bus.emit('membership', m);
        }
        return { member: m, reused: false };
      },
    });
    ctx.route('GET', '/api/v1/sessions/:sid/seats', { need: 'access' }, r => {
      const occ = seats.occupied(r.session.id),
        lim = seats.limit(r.cls);
      return {
        limit: lim,
        occupied: occ,
        available: Math.max(0, lim - occ),
        hardLimit: ctx.cfg.hardLimit,
        tier: ctx.largeClass?.tierOf(r.cls) || 'interactive',
      };
    });
  },
};
