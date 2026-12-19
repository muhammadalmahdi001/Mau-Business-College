// B9-004: sessions moved at least N times (default 2): how many moves, how far in total, and the last reason.
import { rpt, mine, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'reschedule-churn',
  code: 'B9-004',
  group: 'sched9',
  order: 2004,
  path: '/api/v1/b9/sched/reschedule-churn',
  name: 'Reschedule churn: sessions that keep being moved',
  summary:
    'From the schedule history, each session moved at least the chosen number of times is listed with the number of moves, the total distance moved in hours (sum of absolute shifts), the final reason, and who moved it last. Frequent moving is a planning problem to fix at the source.',
  fields: [
    { name: 'minMoves', label: 'Minimum moves', type: 'number', default: 2, optional: true },
    { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 180, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'moves', label: 'Moves' },
    { key: 'shiftHours', label: 'Total shift (h)' },
    { key: 'lastReason', label: 'Last reason' },
    { key: 'lastBy', label: 'Moved by' },
  ],
  run(ctx, r) {
    const min = clamp(r.query.minMoves, 2, 1, 50),
      since = Date.now() - clamp(r.query.sinceDays, 180, 1, 3650) * 86400000;
    const by = new Map();
    for (const h of ctx.db.t('schedule_history').where(h => h.ts >= since))
      (by.get(h.sessionId) || by.set(h.sessionId, []).get(h.sessionId)).push(h);
    const rows = [];
    for (const [sid, list] of by) {
      const s = ctx.db.t('sessions').get(sid);
      if (!s || list.length < min || !mine(ctx, r, s)) continue;
      list.sort((a, b) => a.ts - b.ts);
      const last = list[list.length - 1];
      rows.push({
        title: ctx.kit.cls(s)?.title,
        moves: list.length,
        shiftHours: Math.round(list.reduce((a, h) => a + Math.abs(h.toStart - h.fromStart), 0) / 36000) / 100,
        lastReason: last.reason || '',
        lastBy: ctx.kit.userName(last.actor),
      });
    }
    rows.sort((a, b) => b.moves - a.moves || b.shiftHours - a.shiftHours);
    return { rows, summary: `${rows.length} session(s) moved ${min}+ times.` };
  },
});
