export default {
  id: 'attendance-dispute',
  order: 58,
  codes: {
    'LC-226': ['B', 'Students submit attendance disputes'],
    'LC-227': ['B', 'Disputes routed to lead trainer and admin'],
    'LC-228': ['B', 'Dispute decisions recorded'],
    'LC-353': ['B', 'Trainer notified of disputes'],
    'LC-483': ['B', 'Dispute form on student dashboard'],
  },
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/attendance/dispute', { need: 'access' }, r => {
      if (r.session.status !== 'ended') throw new ctx.HttpError(409, 'class_not_ended');
      const a = ctx.db.t('attendance').find(x => x.sessionId === r.session.id && x.userId === r.user.id);
      if (!a) throw new ctx.HttpError(404, 'no_attendance_record');
      const b = ctx.validate(r.body, { reason: 'str:10..500' });
      if (
        ctx.db
          .t('disputes')
          .find(d => d.sessionId === r.session.id && d.userId === r.user.id && d.status === 'open')
      )
        throw new ctx.HttpError(409, 'dispute_already_open');
      const d = ctx.db.t('disputes').insert({
        sessionId: r.session.id,
        userId: r.user.id,
        attendanceId: a.id,
        statusAtDispute: a.officialStatus || a.technicalStatus,
        reason: b.reason,
        status: 'open',
        routedTo: [r.session.substituteLeadId || r.cls.leadId, 'admin'],
      });
      ctx.log.audit(r, 'attendance.dispute.submitted', { reason: b.reason }, d.id);
      ctx.notify?.([r.session.substituteLeadId || r.cls.leadId], {
        type: 'attendance.dispute',
        title: 'Attendance dispute',
        body: `A student disputed attendance for ${r.cls.title}`,
        sessionId: r.session.id,
        dedupeKey: 'disp:' + d.id,
      });
      return { dispute: d };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/attendance/disputes', { need: 'staff' }, r => ({
      disputes: ctx.db
        .t('disputes')
        .where(d => d.sessionId === r.session.id)
        .map(d => ({ ...d, name: ctx.db.t('users').get(d.userId)?.name })),
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/attendance/disputes/:did/decide', { need: 'lead' }, r => {
      const d = ctx.db.t('disputes').get(r.params.did);
      if (!d || d.sessionId !== r.session.id || d.status !== 'open')
        throw new ctx.HttpError(404, 'no_open_dispute');
      const b = ctx.validate(r.body, {
        decision: 'enum:upheld|rejected',
        note: 'str:5..400',
        toStatus: 'str:3..20?',
      });
      ctx.db
        .t('disputes')
        .update(d.id, { status: b.decision, decidedBy: r.user.id, decidedAt: Date.now(), note: b.note });
      let correction = null;
      if (b.decision === 'upheld')
        correction = ctx.db.t('att_corrections').insert({
          sessionId: d.sessionId,
          attendanceId: d.attendanceId,
          userId: d.userId,
          kind: 'dispute',
          fromStatus: d.statusAtDispute,
          toStatus: b.toStatus || 'present',
          reason: 'Dispute upheld: ' + b.note,
          submittedBy: r.user.id,
          status: 'pending',
        });
      ctx.log.audit(r, 'attendance.dispute.decided', { decision: b.decision, note: b.note }, d.id);
      ctx.notify?.([d.userId], {
        type: 'attendance.dispute.decision',
        title: 'Dispute ' + b.decision,
        body: b.note,
        sessionId: d.sessionId,
        dedupeKey: 'dd:' + d.id,
      });
      return { ok: true, correctionPendingApproval: correction?.id || null };
    });
  },
};
