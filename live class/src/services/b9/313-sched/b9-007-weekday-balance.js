// B9-007: sessions per weekday for a cohort and an evenness index (normalised entropy, 1 = perfectly even over Mon–Fri).
import { rpt, needCohortId, cohortsOf, lp, round, dowName } from '../../../lib/b9.js';
export default rpt({
  id: 'weekday-balance',
  code: 'B9-007',
  group: 'sched9',
  order: 2007,
  path: '/api/v1/b9/sched/weekday-balance',
  name: 'Weekday balance: how evenly a cohort’s classes spread across Monday to Friday',
  summary:
    'Counts non-cancelled classes per weekday for the cohort and computes Shannon entropy over the five weekdays divided by log 5. 1.00 means an even week; a value near 0 means everything is stacked on one day. Weekend classes are counted separately.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'day', label: 'Weekday' },
    { key: 'classes', label: 'Classes' },
    { key: 'hours', label: 'Hours' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r);
    const cnt = [0, 0, 0, 0, 0, 0, 0],
      hrs = [0, 0, 0, 0, 0, 0, 0];
    for (const s of ctx.db
      .t('sessions')
      .where(s => s.status !== 'cancelled' && ctx.kit.cls(s)?.cohortId === id && !ctx.kit.cls(s)?.drill)) {
      const w = lp(s.plannedStart).wd;
      cnt[w]++;
      hrs[w] += (s.plannedEnd - s.plannedStart) / 3600000;
    }
    const wk = [1, 2, 3, 4, 5].map(w => cnt[w]),
      tot = wk.reduce((a, b) => a + b, 0);
    let H = 0;
    for (const x of wk) if (x) H -= (x / tot) * Math.log(x / tot);
    const evenness = tot ? round(H / Math.log(5), 3) : null;
    const rows = [1, 2, 3, 4, 5, 6, 0].map(w => ({
      day: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][w],
      classes: cnt[w],
      hours: round(hrs[w], 1),
    }));
    return {
      rows,
      evenness,
      weekendClasses: cnt[0] + cnt[6],
      summary: tot
        ? `Evenness ${evenness} over ${tot} weekday class(es).`
        : 'No classes planned for this cohort.',
    };
  },
});
