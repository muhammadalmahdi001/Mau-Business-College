// B4-068: sweep-line over real join/leave times to find the peak number of people in live classes at once, and the busiest hours of the week.
import { svc, get, tbl, F } from '../../../lib/b4.js';
export default svc({
  id: 'peak-concurrency-planner',
  code: 'B4-068',
  group: 'capacity',
  order: 300,
  who: ['admin'],
  name: 'Peak concurrency planner: busiest moments across all classes from join/leave times',
  summary:
    'Turns every membership of the last N days into an interval (admitted → left, or class end) and sweeps them to find the highest number of people connected at once, when it happened, and the weekday-hour slots that reached the highest concurrency. Compare the peak with the capacity you plan for.',
  actions: [
    get(
      'Find peaks',
      '/api/v1/b4/capacity/peak-concurrency',
      tbl('slots', 'slot|Weekday hour', 'peak|Peak people'),
      {
        fields: [F.num('days', 'Look back (days)', 30), F.num('capacity', 'Planned capacity (people)', 100)],
      },
    ),
  ],
  init(ctx) {
    const { tz } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/capacity/peak-concurrency', { need: 'admin' }, r => {
      const b = ctx.validate(r.query, { days: 'int:1..180?', capacity: 'int:1..100000?' });
      const since = Date.now() - (b.days || 30) * 86400000;
      const ev = [];
      for (const m of ctx.db.t('memberships').where(m => m.joinedAt && m.joinedAt >= since)) {
        const s = ctx.db.t('sessions').get(m.sessionId);
        const end = m.leftAt || s?.actualEnd || Math.min(Date.now(), m.joinedAt + 3 * 3600000);
        if (end > m.joinedAt) {
          ev.push([m.joinedAt, 1], [end, -1]);
        }
      }
      ev.sort((a, c) => a[0] - c[0] || a[1] - c[1]);
      let cur = 0,
        peak = 0,
        at = null;
      const slots = new Map();
      for (const [t, d] of ev) {
        cur += d;
        if (cur > peak) {
          peak = cur;
          at = t;
        }
        const p = tz.parts(t);
        const k = `${tz.WD[p.wd]} ${String(p.hh).padStart(2, '0')}:00`;
        slots.set(k, Math.max(slots.get(k) || 0, cur));
      }
      return {
        intervals: ev.length / 2,
        peak,
        peakAt: at,
        capacity: b.capacity || 100,
        overCapacity: peak > (b.capacity || 100),
        slots: [...slots]
          .map(([slot, p]) => ({ slot, peak: p }))
          .sort((a, c) => c.peak - a.peak)
          .slice(0, 8),
      };
    });
  },
});
