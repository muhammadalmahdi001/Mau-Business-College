// B3-055: weekly attendance rate series for a cohort with a least-squares trend (percentage points per week) and plain-language direction.
export default {
  id: 'cohort-attendance-trend',
  order: 132,
  group: 'attendance',
  codes: { 'B3-055': ['B', 'Cohort attendance trend: weekly rate series + linear-regression slope'] },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Cohort attendance trend',
    summary:
      'Rate per ISO week = attended ÷ (attended + absent). Slope is an ordinary least-squares fit over the weeks; small samples are flagged.',
    actions: [
      {
        id: 'run',
        label: 'Trend',
        method: 'GET',
        path: '/api/v1/b3/attendance/trend',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: { type: 'bars', rows: 'weeks', label: 'week', value: 'pct', fmt: 'pct' },
        note: 'text',
      },
    ],
  },
  init(ctx) {
    const { stats, tz } = ctx.kit;
    ctx.route('GET', '/api/v1/b3/attendance/trend', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      const M = ctx.kit.matrix({ cohortId: b.cohortId });
      const w = new Map();
      for (const s of M.sessions) {
        const k = tz.weekKey(s.actualStart || s.plannedStart);
        const e = w.get(k) || { week: k, a: 0, n: 0 };
        for (const uid of M.students) {
          const st = M.status(s.id, uid);
          if (ctx.kit.ATTENDED.includes(st)) {
            e.a++;
            e.n++;
          } else if (st === 'absent') e.n++;
        }
        w.set(k, e);
      }
      const weeks = [...w.values()]
        .filter(x => x.n)
        .sort((a, c) => a.week.localeCompare(c.week))
        .map(x => ({ week: x.week, pct: stats.pct(x.a, x.n), records: x.n }));
      const reg = stats.linreg(
        weeks.map((_, i) => i),
        weeks.map(x => x.pct),
      );
      const slope = reg ? stats.round(reg.slope, 2) : null;
      return {
        weeks,
        slopePointsPerWeek: slope,
        text:
          weeks.length < 4
            ? 'Fewer than 4 weeks of data: treat the trend as indicative only.'
            : slope > 1
              ? `Improving about ${slope} points per week.`
              : slope < -1
                ? `Declining about ${Math.abs(slope)} points per week.`
                : 'Broadly stable.',
      };
    });
  },
};
