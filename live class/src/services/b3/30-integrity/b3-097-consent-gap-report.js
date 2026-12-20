// B3-097: finds people who attended a recorded class without an acknowledged recording notice on file, so the gap can be explained before the recording is shared.
export default {
  id: 'consent-gap-report',
  order: 160.6,
  group: 'integrity',
  codes: {
    'B3-097': [
      'B',
      'Consent-gap report: attendees of recorded classes with no recording-notice acknowledgement',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Recording consent gaps',
    summary:
      'For every ended class with recording enabled, lists participants who have an attendance record but no acknowledgement row for the notice. Join normally forces acknowledgement, so gaps point at data created by correction, migration or a bypassed path.',
    actions: [
      {
        id: 'run',
        label: 'Scan',
        method: 'GET',
        path: '/api/v1/b3/integrity/consent-gaps',
        fields: [
          { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 60, optional: true },
        ],
        auto: true,
        render: {
          type: 'table',
          rows: 'gaps',
          cols: [
            { key: 'class', label: 'Class' },
            { key: 'sessionId', label: 'Session' },
            { key: 'name', label: 'Person' },
            { key: 'role', label: 'Role' },
            { key: 'hasRecording', label: 'Recording exists' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/b3/integrity/consent-gaps', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.query, { sinceDays: 'int:1..720?' });
      const since = Date.now() - (b.sinceDays ?? 60) * 86400000;
      const gaps = [];
      let sessions = 0;
      for (const s of ctx.kit.sessionsWhere(
        (x, c) =>
          ['ended', 'archived'].includes(x.status) &&
          c.policy.recording !== 'off' &&
          (x.actualStart || x.plannedStart) >= since,
      )) {
        sessions++;
        const has = new Set(
          ctx.db
            .t('consents')
            .where(c => c.sessionId === s.id)
            .map(c => c.userId),
        );
        const rec = ctx.db.t('recordings').count(x => x.sessionId === s.id) > 0;
        for (const a of ctx.kit.attendanceOf(s.id))
          if (ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a)) && !has.has(a.userId))
            gaps.push({
              class: ctx.kit.cls(s)?.title,
              sessionId: s.id,
              userId: a.userId,
              name: ctx.kit.userName(a.userId),
              role: ctx.kit.user(a.userId)?.role,
              hasRecording: rec ? 'yes' : 'no',
            });
      }
      return { gaps, sessionsScanned: sessions };
    });
  },
};
