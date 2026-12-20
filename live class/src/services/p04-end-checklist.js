export default {
  id: 'class-end-checklist',
  order: 55.2,
  codes: {
    'LC-470': ['B', 'Class-end checklist computed from live data'],
    'LC-466': [
      'B',
      'Trainer views class-specific audit events permitted by policy (security/auth events excluded)',
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/end-checklist', { need: 'staff' }, r => {
      const s = r.session.id;
      const att = ctx.db.t('attendance').where(a => a.sessionId === s);
      const items = [
        ['session_ended', 'Class has ended', r.session.status === 'ended'],
        ['attendance_finalised', 'Attendance record generated', att.length > 0],
        [
          'attendance_reviewed',
          'No attendance awaiting review',
          att.length > 0 && !att.some(a => a.state === 'pending_review'),
        ],
        [
          'recordings_done',
          'No recording still processing',
          !ctx.db.t('recordings').some?.(() => false) &&
            !ctx.db
              .t('recordings')
              .where(x => x.sessionId === s && ['recording', 'finalizing'].includes(x.state)).length,
        ],
        [
          'polls_closed',
          'All polls and quizzes closed',
          !ctx.db.t('polls').where(p => p.sessionId === s && p.status === 'open').length &&
            !ctx.db.t('quizzes').where(q => q.sessionId === s && q.status === 'open').length,
        ],
        [
          'disputes_resolved',
          'No open attendance disputes',
          !ctx.db.t('disputes').where(d => d.sessionId === s && d.status === 'open').length,
        ],
        [
          'corrections_decided',
          'No corrections awaiting approval',
          !ctx.db.t('att_corrections').where(c => c.sessionId === s && c.status === 'pending').length,
        ],
        [
          'incidents_resolved',
          'No open incidents',
          !ctx.db.t('incidents').where(i => i.sessionId === s && i.status === 'open').length,
        ],
      ];
      return {
        items: items.map(([id, label, done]) => ({ id, label, done })),
        complete: items.every(i => i[2]),
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/audit', { need: 'staff' }, r => {
      const hide = /^(auth|authz|security|audit)\./;
      return {
        events: ctx.audit
          .read()
          .filter(e => e.sessionId === r.session.id && !hide.test(e.type))
          .slice(-200)
          .map(e => ({
            seq: e.seq,
            ts: e.ts,
            type: e.type,
            actor: ctx.db.t('users').get(e.actorId)?.name || e.actorId,
            role: e.actorRole,
          })),
        note: 'Security and authentication events are visible to auditors only.',
      };
    });
  },
};
