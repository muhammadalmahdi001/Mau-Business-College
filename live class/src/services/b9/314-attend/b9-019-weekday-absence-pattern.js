// B9-019: students whose absences cluster on one weekday (at least 3 absences and at least half on the same weekday).
import { rpt, needCohortId, startOf, dowName, round } from '../../../lib/b9.js';
export default rpt({
  id: 'weekday-absence-pattern',
  code: 'B9-019',
  group: 'attend9',
  order: 2019,
  path: '/api/v1/b9/attend/weekday-absences',
  name: 'Weekday absence pattern: students who keep missing the same day',
  summary:
    'For each student with at least 3 absences the weekday of every absence is counted. When one weekday holds at least half of them it is reported with the share — often a job, a market day or a bus that explains it and can be talked about.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'day', label: 'Weekday' },
    { key: 'onDay', label: 'Absences that day' },
    { key: 'absences', label: 'All absences' },
    { key: 'sharePct', label: 'Share (%)' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r);
    const M = ctx.kit.matrix({ cohortId: id });
    const rows = [];
    for (const u of M.students) {
      const d = {};
      let n = 0;
      for (const s of M.sessions)
        if (M.status(s.id, u) === 'absent') {
          const k = dowName(startOf(s));
          d[k] = (d[k] || 0) + 1;
          n++;
        }
      if (n < 3) continue;
      const [day, c] = Object.entries(d).sort((a, b) => b[1] - a[1])[0];
      if (c / n >= 0.5)
        rows.push({
          student: ctx.kit.userName(u),
          day,
          onDay: c,
          absences: n,
          sharePct: round((100 * c) / n, 1),
        });
    }
    rows.sort((a, b) => b.absences - a.absences);
    return { rows, summary: `${rows.length} student(s) with a weekday pattern.` };
  },
});
