export default {
  id: 'join-flow',
  order: 40,
  codes: {
    'LC-014': ['B', 'Join reachable directly from timetable/dashboard via session id (UI)'],
    'LC-015': ['B', 'Trainer timetable launches class directly'],
    'LC-067': ['B', 'Waiting room'],
    'LC-033': ['B', 'Waiting-room policy: always | late_only | off'],
    'LC-082': ['B', 'Re-entry after removal only when policy permits'],
  },
  init(ctx) {
    const M = () => ctx.db.t('memberships');
    const join = (ctx.joinFlow = {
      join(r) {
        const { session: s, cls, user, access } = r;
        const b = ctx.validate(r.body, { displayName: 'str:2..40?', ackRecording: 'bool?' });
        const w = ctx.window.check(s, cls, access.relation);
        if (!w.ok) throw new ctx.HttpError(403, w.reason, { window: w });
        for (const chk of ctx.joinChecks) chk(r, b);
        let m = ctx.seats.memberAny(s.id, user.id);
        if (m?.state === 'rejected') throw new ctx.HttpError(403, 'admission_rejected');
        if (m?.state === 'removed' && !m.reentry)
          throw new ctx.HttpError(403, 'removed_reentry_not_permitted');
        const staff = ['lead', 'co', 'admin'].includes(access.relation);
        const dn = ctx.displayName.resolve(user, b.displayName, s.id, access.relation);
        if (staff && s.status === 'scheduled')
          ctx.sm.transition(s, 'open', { actor: user.id, reason: 'staff_joined' });
        const pol = cls.policy.waitingRoom || 'late_only';
        const live = ['live', 'paused'].includes(s.status);
        const wait =
          !staff &&
          access.relation !== 'observer' &&
          !(m && ctx.seats.HOLD.includes(m.state)) &&
          (pol === 'always' || (pol === 'late_only' && live) || m?.state === 'removed');
        if (wait) {
          if (m)
            M().update(m.id, {
              state: 'waiting',
              role: access.relation,
              displayName: dn,
              requestedAt: Date.now(),
            });
          else
            m = M().insert({
              sessionId: s.id,
              userId: user.id,
              role: access.relation,
              state: 'waiting',
              displayName: dn,
              requestedAt: Date.now(),
            });
          ctx.seats.event(s.id, user.id, 'waiting_requested');
          ctx.rt.publish(s.id, 'waiting.changed', { userId: user.id, name: dn }, { staffOnly: true });
          return { state: 'waiting', member: { id: m.id } };
        }
        const res = ctx.seats.admit(s, cls, user, access.relation, { displayName: dn, actor: user.id });
        if (!res.reused) {
          ctx.log.audit(r, 'admission.granted', { role: access.relation, via: 'direct' }, user.id);
          ctx.rt.publish(s.id, 'roster.changed', { userId: user.id, state: 'active' });
        }
        return {
          state: res.member.state,
          member: { id: res.member.id, role: res.member.role },
          reused: res.reused,
          seats: { occupied: ctx.seats.occupied(s.id), limit: ctx.seats.limit(cls) },
        };
      },
    });
    ctx.route('POST', '/api/v1/sessions/:sid/join', { need: 'access' }, r => join.join(r));
  },
};
