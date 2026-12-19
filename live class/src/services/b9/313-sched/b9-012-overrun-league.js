// B9-012: per trainer the mean minutes by which ended classes ran past (or short of) the planned end.
import { rpt, endedOf, mine, avg, round, clamp, median } from '../../../lib/b9.js';
export default rpt({
  id: 'overrun-league',
  code: 'B9-012',
  group: 'sched9',
  order: 2012,
  path: '/api/v1/b9/sched/overrun-league',
  name: 'Overrun league: who finishes later or earlier than planned',
  summary:
    'For ended classes in the look-back window the difference between actual end and planned end is averaged per trainer (positive = ran over, negative = finished early). The share running more than 10 minutes over is also shown. Needs at least 3 classes per trainer.',
  fields: [{ name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 90, optional: true }],
  cols: [
    { key: 'trainer', label: 'Trainer' },
    { key: 'classes', label: 'Classes' },
    { key: 'meanOverMin', label: 'Mean over (min)' },
    { key: 'medianOverMin', label: 'Median over (min)' },
    { key: 'over10Pct', label: 'Over 10 min (%)' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.sinceDays, 90, 1, 3650) * 86400000;
    const by = new Map();
    for (const s of endedOf(ctx, { since })) {
      if (!s.actualEnd || !mine(ctx, r, s)) continue;
      const id = ctx.kit.leadIdOf(s);
      (by.get(id) || by.set(id, []).get(id)).push((s.actualEnd - s.plannedEnd) / 60000);
    }
    const rows = [...by]
      .filter(([, a]) => a.length >= 3)
      .map(([id, a]) => ({
        trainer: ctx.kit.userName(id),
        classes: a.length,
        meanOverMin: round(avg(a), 1),
        medianOverMin: round(median(a), 1),
        over10Pct: round((100 * a.filter(x => x > 10).length) / a.length, 1),
      }))
      .sort((a, b) => b.meanOverMin - a.meanOverMin);
    return { rows, summary: `${rows.length} trainer(s) ranked.` };
  },
});
