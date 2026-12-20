// B8-013: sessions whose time was set or changed less than N hours before the start, counted per trainer.
import { watched, clamp, nowOf, mine } from '../../../lib/b8.js';
export default watched({
  id: 'late-notice-monitor',
  code: 'B8-013',
  group: 'sched8',
  order: 1013,
  alert: 'timetable.late_notice',
  path: '/api/v1/b8/sched/late-notice',
  name: 'Late-notice monitor: schedule changes made too close to the class start',
  summary:
    'Reads the schedule history: a change whose timestamp is less than the notice period (default 24 h) before the old or the new start counts as late. Reports per trainer with the rate against all changes in the window.',
  fields: [
    { name: 'noticeHours', label: 'Notice (hours)', type: 'number', default: 24, optional: true },
    { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 30, optional: true },
  ],
  cols: [
    { key: 'trainer', label: 'Trainer' },
    { key: 'changes', label: 'Changes' },
    { key: 'late', label: 'Late' },
    { key: 'ratePct', label: 'Late %' },
  ],
  run(ctx, r) {
    const now = nowOf(r),
      n = clamp(r.query.noticeHours, 24, 1, 168) * 3600000,
      since = now - clamp(r.query.sinceDays, 30, 1, 365) * 86400000;
    const m = new Map();
    for (const h of ctx.db.t('schedule_history').where(h => h.ts >= since && h.actor !== 'portal')) {
      const s = ctx.db.t('sessions').get(h.sessionId);
      if (!s || !mine(ctx, r, s)) continue;
      const lead = ctx.kit.leadIdOf(s);
      const x = m.get(lead) || { trainer: ctx.kit.userName(lead), changes: 0, late: 0 };
      x.changes++;
      if (h.fromStart - h.ts < n || h.toStart - h.ts < n) x.late++;
      m.set(lead, x);
    }
    const rows = [...m.values()]
      .map(x => ({ ...x, ratePct: Math.round((1000 * x.late) / x.changes) / 10 }))
      .filter(x => x.late > 0)
      .sort((a, b) => b.late - a.late);
    return { rows, summary: `${rows.length} trainer(s) with late-notice changes.` };
  },
});
