export default {
  id: 'session-reschedule',
  order: 27,
  codes: {
    'LC-037': ['B', 'Reschedule with conflict checks and notification event'],
    'LC-046': ['B', 'Schedule change history (append-only table + ledger)'],
    'LC-047': ['B', 'Affected participants notified of schedule changes'],
  },
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/reschedule', { need: 'lead' }, r => {
      const b = ctx.validate(r.body, { reason: 'str:5..300' });
      if (!['scheduled', 'open', 'draft'].includes(r.session.status))
        throw new ctx.HttpError(409, 'cannot_reschedule_now');
      const t = ctx.timeRules.normalize({
        startAt: r.body.startAt,
        endAt: r.body.endAt,
        tz: r.cls.tz,
        policy: r.cls.policy,
      });
      const conflicts = ctx.conflicts.find({
        leadId: r.session.substituteLeadId || r.cls.leadId,
        coIds: r.cls.coIds,
        cohortId: r.cls.cohortId,
        roomId: r.cls.roomId,
        start: t.plannedStart,
        end: t.plannedEnd,
        exclude: r.session.id,
      });
      if (conflicts.length) throw new ctx.HttpError(409, 'schedule_conflict', { conflicts });
      ctx.db.t('schedule_history').insert({
        sessionId: r.session.id,
        fromStart: r.session.plannedStart,
        fromEnd: r.session.plannedEnd,
        toStart: t.plannedStart,
        toEnd: t.plannedEnd,
        reason: b.reason,
        actor: r.user.id,
        ts: Date.now(),
      });
      ctx.db.t('sessions').update(r.session.id, {
        plannedStart: t.plannedStart,
        plannedEnd: t.plannedEnd,
        status: 'scheduled',
        reminded: [],
      });
      ctx.log.audit(
        r,
        'session.rescheduled',
        { fromStart: r.session.plannedStart, toStart: t.plannedStart, reason: b.reason },
        r.session.id,
      );
      ctx.bus.emit('session.rescheduled', {
        session: ctx.db.t('sessions').get(r.session.id),
        reason: b.reason,
      });
      return { session: ctx.db.t('sessions').get(r.session.id) };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/schedule-history', { need: 'access' }, r => ({
      history: ctx.db.t('schedule_history').where(h => h.sessionId === r.session.id),
    }));
  },
};
