// B3-099: shows what a legal hold on a class would preserve (recordings, chat, attendance, quizzes) and how long holds have been open, flagging holds older than 180 days for review.
export default {
  id: 'legal-hold-impact',
  order: 160.8,
  group: 'integrity',
  codes: {
    'B3-099': [
      'B',
      'Legal-hold impact: what a hold preserves, when disposal would have happened, stale-hold review list',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Legal-hold impact',
    summary:
      'Pick a class to see what is held back from disposal and when disposal would otherwise happen. The review list shows active holds and flags any older than 180 days.',
    actions: [
      {
        id: 'impact',
        label: 'Impact for a class',
        method: 'GET',
        path: '/api/v1/b3/integrity/hold-impact',
        fields: [{ name: 'sessionId', label: 'Class session', ref: 'sessions' }],
        render: { type: 'kv' },
      },
      {
        id: 'review',
        label: 'Active holds',
        method: 'GET',
        path: '/api/v1/b3/integrity/holds-review',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'holds',
          cols: [
            { key: 'sessionId', label: 'Class' },
            { key: 'reason', label: 'Reason' },
            { key: 'ageDays', label: 'Age (days)' },
            { key: 'review', label: 'Review' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const DAY = 86400000;
    ctx.route('GET', '/api/v1/b3/integrity/hold-impact', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.query, { sessionId: 'str:1..64' });
      const s = ctx.kit.session(b.sessionId),
        c = ctx.kit.cls(s);
      const recs = ctx.db.t('recordings').where(x => x.sessionId === s.id && x.state !== 'disposed');
      const due = (s.actualEnd || s.plannedEnd) + c.policy.retentionDays * DAY;
      const hold = ctx.db.t('legal_holds').find(h => h.sessionId === s.id && !h.releasedAt);
      return {
        class: c.title,
        status: s.status,
        underHold: !!hold,
        holdReason: hold?.reason || null,
        recordings: recs.length,
        recordingMB: ctx.kit.stats.round(recs.reduce((a, x) => a + (x.size ?? x.bytes ?? 0), 0) / 1048576, 1),
        chatMessages: ctx.db.t('chat').count(m => m.sessionId === s.id && !m.purged),
        attendanceRows: ctx.kit.attendanceOf(s.id).length,
        quizAttempts: ctx.db.t('quiz_attempts').count(a => a.sessionId === s.id),
        disposalWouldBeOn: new Date(due).toISOString().slice(0, 10),
        alreadyPastDisposalDate: due < Date.now(),
      };
    });
    ctx.route('GET', '/api/v1/b3/integrity/holds-review', { need: 'any', roles: ['admin'] }, () => ({
      holds: ctx.db
        .t('legal_holds')
        .where(h => !h.releasedAt)
        .map(h => {
          const age = Math.floor((Date.now() - h.createdAt) / DAY);
          return {
            id: h.id,
            sessionId: h.sessionId,
            reason: h.reason,
            ageDays: age,
            review: age > 180 ? 'REVIEW: older than 180 days' : 'ok',
          };
        })
        .sort((a, c) => c.ageDays - a.ageDays),
    }));
  },
};
