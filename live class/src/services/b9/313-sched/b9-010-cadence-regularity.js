// B9-010: for each class with 4+ sessions the gaps between consecutive session starts; a high coefficient of variation means an irregular rhythm.
import { rpt, mine, avg, sd, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'cadence-regularity',
  code: 'B9-010',
  group: 'sched9',
  order: 2010,
  path: '/api/v1/b9/sched/cadence',
  name: 'Cadence regularity: classes whose sessions come at an uneven rhythm',
  summary:
    'The gaps (in days) between consecutive non-cancelled sessions of one class are measured. The coefficient of variation (standard deviation ÷ mean) above the threshold (default 0.5) marks an irregular series; the longest gap is shown. Students learn better from a steady weekly rhythm.',
  fields: [{ name: 'maxCv', label: 'Flag above CV', type: 'number', default: 0.5, optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'sessions', label: 'Sessions' },
    { key: 'meanGapDays', label: 'Mean gap (d)' },
    { key: 'longestGapDays', label: 'Longest gap (d)' },
    { key: 'cv', label: 'CV' },
  ],
  run(ctx, r) {
    const max = clamp(r.query.maxCv, 0.5, 0.05, 5);
    const by = new Map();
    for (const s of ctx.db.t('sessions').where(s => s.status !== 'cancelled')) {
      const c = ctx.kit.cls(s);
      if (!c || c.drill || !mine(ctx, r, s)) continue;
      (by.get(c.id) || by.set(c.id, []).get(c.id)).push(s.plannedStart);
    }
    const rows = [];
    for (const [cid, a] of by) {
      if (a.length < 4) continue;
      a.sort((x, y) => x - y);
      const g = a.slice(1).map((x, i) => (x - a[i]) / 86400000);
      const m = avg(g),
        cv = m ? sd(g) / m : 0;
      if (cv > max)
        rows.push({
          title: ctx.db.t('classes').get(cid).title,
          sessions: a.length,
          meanGapDays: round(m, 1),
          longestGapDays: round(Math.max(...g), 1),
          cv: round(cv, 2),
        });
    }
    rows.sort((a, b) => b.cv - a.cv);
    return { rows, summary: `${rows.length} irregular series.` };
  },
});
