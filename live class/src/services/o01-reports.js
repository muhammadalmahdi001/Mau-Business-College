export default {
  id: 'reports',
  order: 64,
  codes: {
    'LC-431': ['B', 'Class summary'],
    'LC-440': ['B', 'Filtered date ranges'],
    'LC-441': ['B', 'Course, cohort, trainer and session filters'],
    'LC-442': ['B', 'CSV export'],
    'LC-444': ['B', 'Role-based restrictions on every report'],
    'LC-445': ['B', 'Sensitive report exports recorded in ledger'],
    'LC-446': ['B', "Students cannot view other students' private records"],
    'LC-447': ['B', 'Aggregate analytics without personal data'],
    'LC-449': ['B', 'Report timestamp and time zone'],
    'LC-450': ['B', 'Reproducible filters and data-version (ledger sequence) reference'],
    'LC-443': ['P', 'PDF export', 'Not built; CSV only'],
  },
  init(ctx) {
    const scope = r =>
      ctx.views.forUser(r.user).filter(s => r.user.role === 'admin' || r.user.role === 'trainer');
    const filt = (r, rows) => {
      const q = r.query;
      const from = q.from ? Date.parse(q.from) : 0,
        to = q.to ? Date.parse(q.to) : Infinity;
      return rows.filter(
        s =>
          s.plannedStart >= from &&
          s.plannedStart <= to &&
          (!q.cohort || s.cohortId === q.cohort) &&
          (!q.session || s.id === q.session) &&
          (!q.course || ctx.db.t('classes').get(s.classId).courseId === q.course) &&
          (!q.trainer || ctx.db.t('classes').get(s.classId).leadId === q.trainer),
      );
    };
    const summary = s => {
      const att = ctx.db.t('attendance').where(a => a.sessionId === s.id);
      const peak = Math.max(
        0,
        ...([
          ...new Set(
            ctx.db
              .t('mevents')
              .where(e => e.sessionId === s.id)
              .map(e => e.ts),
          ),
        ].length
          ? [ctx.db.t('memberships').count(m => m.sessionId === s.id && m.admittedAt)]
          : [0]),
      );
      return {
        sessionId: s.id,
        title: s.title,
        status: s.status,
        plannedStart: s.plannedStart,
        durationMin: s.durationMin,
        admitted: peak,
        attendance: att.reduce(
          (o, a) => (
            (o[a.officialStatus || a.technicalStatus] = (o[a.officialStatus || a.technicalStatus] || 0) + 1),
            o
          ),
          {},
        ),
        polls: ctx.db.t('polls').count(p => p.sessionId === s.id),
        chatMessages: ctx.db.t('chat').count(m => m.sessionId === s.id && m.kind === 'msg'),
        recordings: ctx.db.t('recordings').count(x => x.sessionId === s.id && x.state === 'complete'),
      };
    };
    const meta = r => ({
      generatedAt: Date.now(),
      tz: ctx.db.t('classes').all()[0]?.tz || 'UTC',
      filters: r.query,
      dataVersion: { ledgerSeq: ctx.audit.tip().seq },
      measured: true,
    });
    ctx.route('GET', '/api/v1/reports/sessions', { need: 'any', roles: ['admin', 'trainer'] }, r => ({
      ...meta(r),
      rows: filt(r, scope(r)).map(summary),
    }));
    ctx.route('GET', '/api/v1/reports/sessions.csv', { need: 'any', roles: ['admin', 'trainer'] }, r => {
      const rows = filt(r, scope(r)).map(summary);
      const h = [
        'sessionId',
        'title',
        'status',
        'plannedStart',
        'durationMin',
        'admitted',
        'polls',
        'chatMessages',
        'recordings',
      ];
      ctx.log.audit(r, 'report.exported', { report: 'sessions', filters: r.query, rows: rows.length });
      return {
        __raw: {
          body: [
            h.join(','),
            ...rows.map(x =>
              h
                .map(
                  k =>
                    '"' +
                    String(k === 'plannedStart' ? new Date(x[k]).toISOString() : x[k]).replace(/"/g, '""') +
                    '"',
                )
                .join(','),
            ),
          ].join('\n'),
          headers: {
            'content-type': 'text/csv',
            'content-disposition': 'attachment; filename="sessions.csv"',
          },
        },
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/summary', { need: 'staff' }, r => ({
      ...meta(r),
      summary: summary(ctx.views.session(r.session, r.cls, r.user, r.access)),
    }));
    ctx.route('GET', '/api/v1/reports/analytics', { need: 'any', roles: ['admin', 'trainer'] }, r => {
      const rows = filt(r, scope(r)).map(summary);
      return {
        ...meta(r),
        sessions: rows.length,
        ended: rows.filter(x => x.status === 'ended').length,
        avgAdmitted: rows.length ? +(rows.reduce((a, x) => a + x.admitted, 0) / rows.length).toFixed(1) : 0,
        personalData: false,
      };
    });
  },
};
