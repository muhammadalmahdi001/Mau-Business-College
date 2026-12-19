export default {
  id: 'attendance-correction',
  order: 56,
  codes: {
    'LC-219': ['B', 'Trainer-submitted corrections go through approval'],
    'LC-220': ['B', 'Original computed attendance preserved untouched'],
    'LC-221': ['B', 'Reason, actor, timestamp and approval stored per correction'],
    'LC-317': ['B', 'Original and approved replacement both recorded in ledger'],
    'LC-318': ['B', 'Correction reason and approving actor recorded'],
    'LC-233': ['B', 'Approved manual attendance when technical failure prevented admission'],
  },
  init(ctx) {
    const STATES = ['present', 'late', 'left_early', 'excused', 'absent'];
    const submit = (r, uid, to, reason, kind) => {
      const a = ctx.db.t('attendance').find(x => x.sessionId === r.session.id && x.userId === uid);
      if (!a) throw new ctx.HttpError(404, 'attendance_record_not_found_session_not_finalised');
      if (!STATES.includes(to)) throw new ctx.HttpError(400, 'invalid_status');
      const c = ctx.db.t('att_corrections').insert({
        sessionId: r.session.id,
        attendanceId: a.id,
        userId: uid,
        kind,
        fromStatus: ctx.attendanceStatus.effective(a) || a.technicalStatus,
        toStatus: to,
        reason,
        submittedBy: r.user.id,
        status: 'pending',
      });
      ctx.log.audit(r, 'attendance.correction.submitted', { from: c.fromStatus, to, reason, kind }, c.id);
      return c;
    };
    ctx.route('POST', '/api/v1/sessions/:sid/attendance/:uid/correction', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { to: 'str:3..20', reason: 'str:10..400' });
      return { correction: submit(r, r.params.uid, b.to, b.reason, 'correction') };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/attendance/:uid/manual', { need: 'staff' }, r => {
      const b = ctx.validate(r.body, { reason: 'str:10..400' });
      return {
        correction: submit(r, r.params.uid, 'present', 'MANUAL (technical failure): ' + b.reason, 'manual'),
      };
    });
    ctx.route('GET', '/api/v1/attendance/corrections', { need: 'admin' }, () => ({
      corrections: ctx.db.t('att_corrections').where(c => c.status === 'pending'),
    }));
    for (const verb of ['approve', 'reject'])
      ctx.route('POST', `/api/v1/attendance/corrections/:id/${verb}`, { need: 'admin' }, r => {
        const c = ctx.db.t('att_corrections').get(r.params.id);
        if (!c || c.status !== 'pending') throw new ctx.HttpError(404, 'no_pending_correction');
        if (c.submittedBy === r.user.id) throw new ctx.HttpError(403, 'cannot_approve_own_submission');
        ctx.db.t('att_corrections').update(c.id, {
          status: verb === 'approve' ? 'approved' : 'rejected',
          decidedBy: r.user.id,
          decidedAt: Date.now(),
          decisionNote: r.body?.note || null,
        });
        if (verb === 'approve')
          ctx.db.t('attendance').update(c.attendanceId, {
            officialStatus: c.toStatus,
            state: 'final',
            approvedBy: r.user.id,
            approvedAt: Date.now(),
          });
        ctx.audit.append({
          type: 'attendance.correction.' + verb + 'd',
          sessionId: c.sessionId,
          actorId: r.user.id,
          actorRole: 'admin',
          targetId: c.userId,
          correlationId: r.correlationId,
          payload: {
            original: c.fromStatus,
            replacement: c.toStatus,
            reason: c.reason,
            submittedBy: c.submittedBy,
          },
        });
        return { ok: true };
      });
  },
};
