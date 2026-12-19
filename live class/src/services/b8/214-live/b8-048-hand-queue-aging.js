// B8-048: raised hands waiting longer than a few minutes are reported and the lead is nudged once per student.
import { watched, clamp } from '../../../lib/b8.js';
export default watched({
  id: 'hand-queue-aging',
  code: 'B8-048',
  group: 'live8',
  order: 1306,
  path: '/api/v1/b8/live/hand-aging',
  name: 'Hand-queue aging: students waiting too long with a raised hand',
  summary:
    'Reads each live class’s raised-hand queue. A hand raised longer ago than the limit (default 4 minutes) is listed with the minutes waited, the queue position and the number ahead; the lead receives one reminder per waiting student.',
  fields: [{ name: 'waitMin', label: 'Waiting more than (min)', type: 'number', default: 4, optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'name', label: 'Student' },
    { key: 'position', label: 'Position' },
    { key: 'waitedMin', label: 'Waited (min)' },
  ],
  run(ctx, r) {
    const lim = clamp(r.query.waitMin, 4, 1, 60) * 60000,
      now = Date.now();
    const rows = [];
    for (const s of ctx.db.t('sessions').where(s => s.status === 'live')) {
      if (!ctx.kit.mineOrAdmin(r, s)) continue;
      const q = [...ctx.sstate(s.id, 'hands', { queue: [] }).queue].sort((a, b) => a.ts - b.ts);
      q.forEach((h, i) => {
        if (now - h.ts > lim) {
          rows.push({
            title: ctx.kit.cls(s).title,
            name: h.name,
            position: i + 1,
            waitedMin: Math.round((now - h.ts) / 6000) / 10,
          });
          if (r.system)
            ctx.notify([ctx.kit.leadIdOf(s)], {
              type: 'live.hand_waiting',
              sessionId: s.id,
              title: 'A student is waiting',
              body: `${h.name} has had a hand raised for ${Math.round((now - h.ts) / 60000)} minutes.`,
              dedupeKey: 'b8hand:' + s.id + ':' + h.userId + ':' + h.ts,
            });
        }
      });
    }
    return { rows, summary: `${rows.length} hand(s) waiting too long.` };
  },
});
