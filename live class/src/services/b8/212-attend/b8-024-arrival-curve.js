// B8-024: distribution of first-admission times relative to the planned start, with the median, 90th percentile and a recommended waiting-room opening time.
import { rpt, quantile, round } from '../../../lib/b8.js';
export default rpt({
  id: 'arrival-curve',
  code: 'B8-024',
  group: 'attend8',
  order: 1110,
  path: '/api/v1/b8/attend/arrival-curve',
  name: 'Arrival curve: when students actually arrive and when to open the waiting room',
  summary:
    'Offsets (minutes from planned start, negative = early) of every first admission in ended classes of the cohort, in 1-minute buckets. Recommended opening = the 10th-percentile early arrival rounded up plus 2 minutes, kept between 5 and 30 minutes before start.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'offsetMin', label: 'Minutes from start' },
    { key: 'students', label: 'Students' },
  ],
  run(ctx, r) {
    const cid = String(r.query.cohortId || '');
    if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
    ctx.kit.needCohort(r, cid);
    const off = [];
    for (const s of ctx.kit.endedSessions({ cohortId: cid }))
      for (const a of ctx.kit.attendanceOf(s.id)) {
        const f = a.computed?.firstAdmittedAt;
        if (f) off.push(Math.round((f - s.plannedStart) / 60000));
      }
    const b = new Map();
    for (const o of off) b.set(o, (b.get(o) || 0) + 1);
    const rows = [...b].sort((x, y) => x[0] - y[0]).map(([offsetMin, students]) => ({ offsetMin, students }));
    const p10 = quantile(off, 0.1);
    return {
      rows,
      n: off.length,
      medianMin: off.length ? quantile(off, 0.5) : null,
      p90Min: off.length ? quantile(off, 0.9) : null,
      recommendedOpenBeforeMin: off.length
        ? Math.max(5, Math.min(30, Math.ceil(-Math.min(0, p10)) + 2))
        : null,
      summary: off.length
        ? `Median arrival ${quantile(off, 0.5)} min from start; 90% in by ${quantile(off, 0.9)} min.`
        : 'No arrivals recorded.',
    };
  },
});
