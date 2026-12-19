// B3-111: weekly KPI time series for the whole college (classes held, attendance rate, on-time starts, average admitted, quiz average) so trends can be charted.
export default {
  id: 'kpi-series',
  order: 170.8,
  group: 'reports',
  codes: {
    'B3-111': ['B', 'KPI series: weekly classes, attendance, on-time starts, admitted, quiz average'],
  },
  ui: {
    scope: 'global',
    who: ['admin', 'trainer'],
    title: 'Weekly KPIs',
    summary: 'One row per ISO week (Nairobi time). Trainers see only their own classes, admins see all.',
    actions: [
      {
        id: 'run',
        label: 'Series',
        method: 'GET',
        path: '/api/v1/b3/reports/kpi-series',
        fields: [{ name: 'weeks', label: 'Weeks back', type: 'number', default: 12, optional: true }],
        auto: true,
        render: {
          type: 'table',
          rows: 'weeks',
          cols: [
            { key: 'week', label: 'Week' },
            { key: 'classes', label: 'Classes' },
            { key: 'attendancePct', label: 'Attendance %' },
            { key: 'onTimePct', label: 'On-time %' },
            { key: 'avgAdmitted', label: 'Avg admitted' },
            { key: 'quizAvg', label: 'Quiz avg %' },
          ],
        },
        chart: { x: 'week', y: 'attendancePct' },
      },
    ],
  },
  init(ctx) {
    const S = ctx.kit.stats;
    ctx.route('GET', '/api/v1/b3/reports/kpi-series', { need: 'any', roles: ['admin', 'trainer'] }, r => {
      const b = ctx.validate(r.query, { weeks: 'int:2..52?' });
      const since = Date.now() - (b.weeks ?? 12) * 7 * 86400000;
      const by = new Map();
      for (const s of ctx.kit.endedSessions({ since })) {
        if (r.user.role !== 'admin' && ctx.kit.cls(s)?.leadId !== r.user.id) continue;
        const k = ctx.kit.tz.weekKey(s.actualStart || s.plannedStart);
        const e = by.get(k) || { week: k, classes: 0, att: 0, cnt: 0, st: 0, ot: 0, adm: [], q: [] };
        e.classes++;
        if (s.actualStart) {
          e.st++;
          if (s.actualStart - s.plannedStart <= 5 * 60000) e.ot++;
        }
        for (const a of ctx.kit.attendanceOf(s.id)) {
          const t = ctx.kit.statusOf(a);
          if (ctx.kit.ATTENDED.includes(t)) {
            e.att++;
            e.cnt++;
          } else if (t === 'absent') e.cnt++;
        }
        e.adm.push(ctx.db.t('memberships').count(m => m.sessionId === s.id && m.admittedAt));
        for (const a of ctx.db.t('quiz_attempts').where(x => x.sessionId === s.id && x.submittedAt && x.max))
          e.q.push((a.score / a.max) * 100);
        by.set(k, e);
      }
      return {
        weeks: [...by.values()]
          .sort((a, c) => (a.week < c.week ? -1 : 1))
          .map(e => ({
            week: e.week,
            classes: e.classes,
            attendancePct: e.cnt ? S.round((100 * e.att) / e.cnt, 1) : null,
            onTimePct: e.st ? S.round((100 * e.ot) / e.st, 0) : null,
            avgAdmitted: S.round(S.mean(e.adm), 1),
            quizAvg: e.q.length ? S.round(S.mean(e.q), 1) : null,
          })),
      };
    });
  },
};
