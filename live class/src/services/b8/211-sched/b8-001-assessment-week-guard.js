// B8-001: sessions of a cohort that fall inside one of that cohort's configured assessment weeks (ISO week keys) are flagged.
import { watched, sessionsIn, isoWeek, mine, nowOf, b8t, clamp, lp } from '../../../lib/b8.js';
export default watched({
  id: 'assessment-week-guard',
  code: 'B8-001',
  group: 'sched8',
  order: 1001,
  alert: 'timetable.assessment_week',
  path: '/api/v1/b8/sched/assessment-weeks',
  name: 'Assessment-week guard: regular classes scheduled inside a cohort’s assessment week',
  summary:
    'Admins register assessment weeks for a cohort (ISO week such as 2031-W10). Every upcoming class of that cohort inside such a week is listed with its date and trainer, and one alert is raised per scan. Weeks are set with POST.',
  fields: [{ name: 'days', label: 'Days ahead', type: 'number', default: 60, optional: true }],
  cols: [
    { key: 'cohortId', label: 'Cohort' },
    { key: 'title', label: 'Class' },
    { key: 'week', label: 'Assessment week' },
    { key: 'start', label: 'Starts', fmt: 'time' },
    { key: 'lead', label: 'Trainer' },
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b8/sched/assessment-weeks', { need: 'admin' }, r => {
      const b = r.body || {};
      if (!/^\d{4}-W\d{2}$/.test(b.week || '') || !ctx.portal.cohort(b.cohortId))
        throw ctx.HttpError ? new ctx.HttpError(400, 'bad_week_or_cohort') : new Error('bad');
      const T = b8t(ctx)('assess_weeks');
      const row =
        T.find(x => x.cohortId === b.cohortId && x.week === b.week) ||
        T.insert({ cohortId: b.cohortId, week: b.week });
      ctx.log.audit(r, 'b8.assessment_week', b);
      return { week: row };
    });
  },
  run(ctx, r) {
    const now = nowOf(r),
      days = clamp(r.query.days, 60, 1, 365);
    const W = b8t(ctx)('assess_weeks').all();
    const rows = [];
    for (const s of sessionsIn(ctx, now, now + days * 86400000, (s, c) => true)) {
      const c = ctx.kit.cls(s),
        wk = isoWeek(s.plannedStart);
      if (W.some(w => w.cohortId === c.cohortId && w.week === wk) && mine(ctx, r, s))
        rows.push({
          cohortId: c.cohortId,
          title: c.title,
          week: wk,
          start: s.plannedStart,
          lead: ctx.kit.userName(ctx.kit.leadIdOf(s)),
        });
    }
    return { rows, summary: `${rows.length} class(es) inside assessment weeks.` };
  },
});
