export default {
  id: 'state-machine',
  order: 24,
  codes: {
    'LC-044': ['B', 'draft/scheduled/open/live/paused/ended/cancelled/archived states'],
    'LC-045': ['B', 'Valid transitions enforced; invalid rejected'],
    'LC-043': ['B', 'Planned and actual start/end tracked'],
    'LC-283': ['B', 'Start/pause/resume/end/cancel recorded in ledger'],
  },
  init(ctx) {
    const T = {
      draft: ['scheduled', 'cancelled'],
      scheduled: ['open', 'cancelled', 'draft'],
      open: ['live', 'scheduled', 'cancelled', 'ended'],
      live: ['paused', 'ended'],
      paused: ['live', 'ended'],
      ended: ['archived'],
      cancelled: ['archived'],
      archived: [],
    };
    ctx.sm = {
      allowed: T,
      transition(s, to, o = {}) {
        const from = s.status;
        if (!(o.force ? from !== 'archived' : T[from]?.includes(to)))
          throw new ctx.HttpError(409, 'invalid_transition', { from, to });
        const patch = { status: to };
        if (to === 'live' && !s.actualStart) patch.actualStart = Date.now();
        if (to === 'ended') patch.actualEnd = Date.now();
        if (to === 'cancelled') patch.cancelReason = o.reason || null;
        ctx.db.t('sessions').update(s.id, patch);
        ctx.db.t('sm_history').insert({
          sessionId: s.id,
          from,
          to,
          actor: o.actor || 'system',
          reason: o.reason || null,
          forced: !!o.force,
          ts: Date.now(),
        });
        ctx.audit.append({
          type: 'session.' + to,
          sessionId: s.id,
          actorId: o.actor || 'system',
          actorRole: o.actorRole || 'system',
          targetId: s.id,
          correlationId: o.correlationId,
          payload: { from, reason: o.reason || null, forced: !!o.force },
        });
        if (to === 'ended')
          for (const m of ctx.db
            .t('memberships')
            .where(m => m.sessionId === s.id && [...ctx.seats.HOLD, 'waiting'].includes(m.state)))
            ctx.seats.setState(m, 'left', { type: 'session_ended', actor: 'system' });
        ctx.bus.emit('session.state', {
          session: ctx.db.t('sessions').get(s.id),
          from,
          to,
          actor: o.actor,
          reason: o.reason,
        });
        return ctx.db.t('sessions').get(s.id);
      },
    };
  },
};
