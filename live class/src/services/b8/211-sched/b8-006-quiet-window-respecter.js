// B8-006: classes overlapping weekly quiet windows (e.g. Friday prayer 12:30–14:00) are listed with overlap minutes.
import { watched, sessionsIn, lp, nowOf, clamp, mine } from '../../../lib/b8.js';
const parse = s => {
  const m = /^(\d):(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/.exec(s || '');
  return m ? { wd: +m[1], a: +m[2] * 60 + +m[3], b: +m[4] * 60 + +m[5] } : null;
};
export default watched({
  id: 'quiet-window-respecter',
  code: 'B8-006',
  group: 'sched8',
  order: 1006,
  alert: 'timetable.quiet_window',
  path: '/api/v1/b8/sched/quiet-windows',
  name: 'Quiet-window respecter: classes overlapping weekly quiet windows such as Friday prayer',
  summary:
    'Windows are written weekday:HH:MM-HH:MM (0=Sunday), comma separated; default 5:12:30-14:00 (Friday prayer). Each upcoming class overlapping a window on its Nairobi weekday is listed with the overlap.',
  fields: [
    { name: 'windows', label: 'Windows', type: 'text', default: '5:12:30-14:00', optional: true },
    { name: 'days', label: 'Days ahead', type: 'number', default: 30, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'cohortId', label: 'Cohort' },
    { key: 'start', label: 'Starts', fmt: 'time' },
    { key: 'window', label: 'Window' },
    { key: 'overlapMin', label: 'Overlap (min)' },
  ],
  run(ctx, r) {
    const now = nowOf(r),
      days = clamp(r.query.days, 30, 1, 365);
    const W = String(r.query.windows || '5:12:30-14:00')
      .split(',')
      .map(x => [x.trim(), parse(x.trim())]);
    if (W.some(w => !w[1])) throw new ctx.HttpError(400, 'bad_window');
    const rows = [];
    for (const s of sessionsIn(ctx, now, now + days * 86400000)) {
      if (!mine(ctx, r, s)) continue;
      const a = lp(s.plannedStart),
        e = lp(s.plannedEnd - 1);
      if (a.key !== e.key) {
        /* spans midnight: use the first day only */
      }
      const end = a.key === e.key ? e.min + 1 : 1440;
      for (const [txt, w] of W)
        if (w.wd === a.wd) {
          const ov = Math.min(end, w.b) - Math.max(a.min, w.a);
          if (ov > 0) {
            const c = ctx.kit.cls(s);
            rows.push({
              title: c.title,
              cohortId: c.cohortId,
              start: s.plannedStart,
              window: txt,
              overlapMin: ov,
            });
          }
        }
    }
    return { rows, summary: `${rows.length} class(es) overlap a quiet window.` };
  },
});
