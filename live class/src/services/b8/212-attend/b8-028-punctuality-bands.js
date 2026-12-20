// B8-028: share of students arriving on time, ≤5, ≤15 and >15 minutes late, per class, with the last class compared to the five before.
import { rpt, round, pct } from '../../../lib/b8.js';
export default rpt({
  id: 'punctuality-bands',
  code: 'B8-028',
  group: 'attend8',
  order: 1114,
  path: '/api/v1/b8/attend/punctuality-bands',
  name: 'Punctuality bands: on time, up to 5, up to 15 and over 15 minutes late',
  summary:
    'Lateness = first admission − planned start (never negative). Students who never joined are not counted. The trend compares the on-time share of the last class with the mean of the five classes before it.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'last', label: 'Last N classes', type: 'number', default: 8, optional: true },
  ],
  cols: [
    { key: 'date', label: 'Class', fmt: 'time' },
    { key: 'joined', label: 'Joined' },
    { key: 'onTime', label: 'On time' },
    { key: 'upTo5', label: '≤5 min' },
    { key: 'upTo15', label: '≤15 min' },
    { key: 'over15', label: '>15 min' },
    { key: 'onTimePct', label: 'On time %' },
  ],
  run(ctx, r) {
    const cid = String(r.query.cohortId || '');
    if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
    ctx.kit.needCohort(r, cid);
    const last = Math.max(1, Math.min(60, Number(r.query.last) || 8));
    const rows = ctx.kit
      .endedSessions({ cohortId: cid })
      .slice(-last)
      .map(s => {
        const x = {
          date: s.actualStart || s.plannedStart,
          joined: 0,
          onTime: 0,
          upTo5: 0,
          upTo15: 0,
          over15: 0,
        };
        for (const a of ctx.kit.attendanceOf(s.id)) {
          const f = a.computed?.firstAdmittedAt;
          if (!f) continue;
          const m = Math.max(0, (f - s.plannedStart) / 60000);
          x.joined++;
          if (m <= 0) x.onTime++;
          else if (m <= 5) x.upTo5++;
          else if (m <= 15) x.upTo15++;
          else x.over15++;
        }
        x.onTimePct = pct(x.onTime, x.joined);
        return x;
      });
    let trend = null;
    if (rows.length >= 2) {
      const prev = rows
        .slice(-6, -1)
        .map(x => x.onTimePct)
        .filter(v => v !== null);
      if (prev.length && rows.at(-1).onTimePct !== null)
        trend = round(rows.at(-1).onTimePct - prev.reduce((a, b) => a + b, 0) / prev.length, 1);
    }
    return {
      rows,
      trendPts: trend,
      summary:
        trend === null
          ? 'Not enough classes for a trend.'
          : `Last class on-time share is ${trend} points ${trend >= 0 ? 'above' : 'below'} the previous average.`,
    };
  },
});
