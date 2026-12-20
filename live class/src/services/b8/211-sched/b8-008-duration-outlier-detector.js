// B8-008: a class session whose planned length differs from the median of its own class series by more than the tolerance.
import { watched, sessionsIn, nowOf, clamp, mine } from '../../../lib/b8.js';
const med = a => {
  const s = [...a].sort((x, y) => x - y),
    m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
export default watched({
  id: 'duration-outlier-detector',
  code: 'B8-008',
  group: 'sched8',
  order: 1008,
  alert: 'timetable.duration_outlier',
  path: '/api/v1/b8/sched/duration-outliers',
  name: 'Duration outlier detector: sessions much shorter or longer than their series',
  summary:
    'For every class with at least 3 sessions, compares each upcoming session’s planned minutes with the series median; flags deviations above the tolerance (default 25%).',
  fields: [
    { name: 'tolerancePct', label: 'Tolerance %', type: 'number', default: 25, optional: true },
    { name: 'days', label: 'Days ahead', type: 'number', default: 60, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'start', label: 'Starts', fmt: 'time' },
    { key: 'minutes', label: 'Planned min' },
    { key: 'median', label: 'Series median' },
    { key: 'devPct', label: 'Deviation %' },
  ],
  run(ctx, r) {
    const now = nowOf(r),
      tol = clamp(r.query.tolerancePct, 25, 1, 300),
      days = clamp(r.query.days, 60, 1, 365);
    const rows = [];
    const all = ctx.db
      .t('sessions')
      .all()
      .filter(s => s.status !== 'cancelled');
    const by = new Map();
    for (const s of all) (by.get(s.classId) || by.set(s.classId, []).get(s.classId)).push(s);
    for (const [cid, list] of by) {
      if (list.length < 3) continue;
      const md = med(list.map(s => (s.plannedEnd - s.plannedStart) / 60000));
      for (const s of list) {
        if (s.plannedStart < now || s.plannedStart > now + days * 86400000 || !mine(ctx, r, s)) continue;
        const mins = (s.plannedEnd - s.plannedStart) / 60000,
          dev = md ? Math.round((1000 * (mins - md)) / md) / 10 : 0;
        if (Math.abs(dev) > tol)
          rows.push({
            title: ctx.db.t('classes').get(cid)?.title,
            start: s.plannedStart,
            minutes: mins,
            median: md,
            devPct: dev,
          });
      }
    }
    return { rows, summary: `${rows.length} outlier(s).` };
  },
});
