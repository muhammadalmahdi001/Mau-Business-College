// B8-010: a weekly series (same class, same weekday and time) with a missing week between its first and last session.
import { rpt, nowOf, clamp, lp, mine } from '../../../lib/b8.js';
export default rpt({
  id: 'series-gap-detector',
  code: 'B8-010',
  group: 'sched8',
  order: 1010,
  path: '/api/v1/b8/sched/series-gaps',
  name: 'Series gap detector: weeks missing from a weekly class series',
  summary:
    'Groups sessions of one class that fall on the same weekday and start time. When consecutive sessions are more than one week apart, each missing week date is listed (cancelled sessions count as missing).',
  fields: [{ name: 'from', label: 'From (ms, optional)', type: 'number', optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'missing', label: 'Missing date' },
    { key: 'weekday', label: 'Weekday' },
  ],
  run(ctx, r) {
    const from = Number(r.query.from) || Date.now() - 30 * 86400000;
    const rows = [];
    const by = new Map();
    for (const s of ctx.db.t('sessions').all()) {
      if (s.status === 'cancelled' || s.plannedStart < from) continue;
      const p = lp(s.plannedStart);
      const k = s.classId + '|' + p.wd + '|' + p.min;
      (by.get(k) || by.set(k, []).get(k)).push(s);
    }
    for (const [k, list] of by) {
      if (list.length < 2 || !mine(ctx, r, list[0])) continue;
      list.sort((a, b) => a.plannedStart - b.plannedStart);
      for (let i = 1; i < list.length; i++) {
        const d = Math.round(
          lp(list[i].plannedStart).key > ''
            ? (Date.parse(lp(list[i].plannedStart).key) - Date.parse(lp(list[i - 1].plannedStart).key)) /
                86400000
            : 7,
        );
        if (d >= 14 && d % 7 === 0)
          for (let w = 1; w < d / 7; w++) {
            const dt = new Date(Date.parse(lp(list[i - 1].plannedStart).key) + w * 7 * 86400000)
              .toISOString()
              .slice(0, 10);
            rows.push({
              title: ctx.db.t('classes').get(list[0].classId)?.title,
              missing: dt,
              weekday: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][lp(list[0].plannedStart).wd],
            });
          }
      }
    }
    return { rows, summary: `${rows.length} missing week(s).` };
  },
});
