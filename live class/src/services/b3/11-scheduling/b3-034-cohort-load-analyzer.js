// B3-034: hours of scheduled teaching per cohort per day and per week, flagging days/weeks that exceed configurable limits (student fatigue / TVET contact-hour planning).
export default {
  id: 'cohort-load-analyzer',
  order: 123,
  group: 'scheduling',
  codes: {
    'B3-034': ['B', 'Cohort load analyzer: daily/weekly contact hours per cohort with overload flags'],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Cohort load analyzer',
    summary:
      'Sums planned hours per cohort per Nairobi calendar day. Flags days above the daily limit and ISO weeks above the weekly limit.',
    actions: [
      {
        id: 'run',
        label: 'Analyse cohort',
        method: 'GET',
        path: '/api/v1/b3/sched/cohort-load',
        fields: [
          { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
          { name: 'days', label: 'Days ahead', type: 'number', default: 28 },
          { name: 'maxDay', label: 'Max hours/day', type: 'number', default: 6 },
          { name: 'maxWeek', label: 'Max hours/week', type: 'number', default: 25 },
        ],
        render: {
          type: 'table',
          rows: 'daysTable',
          cols: [
            { key: 'day', label: 'Day' },
            { key: 'hours', label: 'Hours' },
            { key: 'classes', label: 'Classes' },
            { key: 'flag', label: 'Flag' },
          ],
        },
        note: 'weekText',
      },
    ],
  },
  init(ctx) {
    const { tz, stats } = ctx.kit;
    ctx.route('GET', '/api/v1/b3/sched/cohort-load', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, {
        cohortId: 'str:1..40',
        days: 'int:1..180',
        maxDay: 'num:1..24?',
        maxWeek: 'num:1..100?',
      });
      const md = b.maxDay ?? 6,
        mw = b.maxWeek ?? 25;
      const t0 = Date.now(),
        t1 = t0 + b.days * 86400000;
      const ss = ctx.kit.sessionsWhere(
        (s, c) =>
          c.cohortId === b.cohortId &&
          s.status !== 'cancelled' &&
          s.plannedStart >= t0 &&
          s.plannedStart < t1,
      );
      const day = new Map(),
        wk = new Map();
      for (const s of ss) {
        const h = (s.plannedEnd - s.plannedStart) / 3600000,
          k = tz.dayKey(s.plannedStart),
          w = tz.weekKey(s.plannedStart);
        const d = day.get(k) || { day: k, hours: 0, classes: 0 };
        d.hours += h;
        d.classes++;
        day.set(k, d);
        wk.set(w, (wk.get(w) || 0) + h);
      }
      const rows = [...day.values()]
        .sort((a, c) => a.day.localeCompare(c.day))
        .map(d => ({ ...d, hours: stats.round(d.hours, 1), flag: d.hours > md ? 'over daily limit' : '' }));
      const weeks = [...wk].map(([w, h]) => ({
        week: w,
        hours: stats.round(h, 1),
        flag: h > mw ? 'over weekly limit' : '',
      }));
      return {
        cohortId: b.cohortId,
        daysTable: rows,
        weeks,
        weekText: weeks.map(w => `${w.week}: ${w.hours} h${w.flag ? ' ⚠' : ''}`).join('  |  '),
      };
    });
  },
};
