export default {
  id: 'attendance-status',
  order: 55.5,
  codes: {
    'LC-217': ['B', 'present/late/left_early/excused/absent/pending_review states'],
    'LC-218': ['B', 'Configurable attendance grace periods (policy.graceMin)'],
    'LC-232': ['B', 'Technical presence kept separate from institutionally approved attendance'],
    'LC-230': ['B', 'Network gaps never auto-penalised: large gaps route to pending_review'],
  },
  init(ctx) {
    ctx.attendanceStatus = {
      derive(session, cls, c) {
        const g = (cls.policy.graceMin ?? 5) * 60000;
        const start = session.actualStart || session.plannedStart,
          end = session.actualEnd || session.plannedEnd;
        const dur = Math.max(1, end - start);
        if (!c.attendedMs) return 'absent';
        if (c.technicalGapMs > 5 * 60000 || c.multiDevice > 2) return 'pending_review';
        const eff = c.attendedMs + c.technicalGapMs;
        if (c.firstAdmittedAt > start + g) return 'late';
        if (c.lastDepartedAt && c.lastDepartedAt < end - g * 2) return 'left_early';
        return eff >= dur * 0.75 ? 'present' : 'left_early';
      },
      effective: a => a.officialStatus || (a.state === 'final' ? a.technicalStatus : null),
    };
    ctx.route('POST', '/api/v1/sessions/:sid/attendance/approve', { need: 'lead' }, r => {
      if (r.session.status !== 'ended') throw new ctx.HttpError(409, 'session_not_ended');
      let n = 0;
      for (const a of ctx.db
        .t('attendance')
        .where(a => a.sessionId === r.session.id && a.state === 'pending_review')) {
        if (a.technicalStatus === 'pending_review') continue;
        ctx.db.t('attendance').update(a.id, {
          officialStatus: a.technicalStatus,
          state: 'final',
          approvedBy: r.user.id,
          approvedAt: Date.now(),
        });
        n++;
      }
      ctx.log.audit(r, 'attendance.approved', { count: n });
      ctx.bus.emit('attendance.approved', { sessionId: r.session.id, count: n });
      return {
        approved: n,
        stillNeedReview: ctx.db
          .t('attendance')
          .count(a => a.sessionId === r.session.id && a.state === 'pending_review'),
      };
    });
  },
};
