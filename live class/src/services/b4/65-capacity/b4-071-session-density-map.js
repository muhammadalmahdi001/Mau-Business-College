// B4-071: weekday × hour grid of upcoming classes, with the working hours that are completely idle.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'session-density-map',
  code: 'B4-071',
  group: 'capacity',
  order: 303,
  who: ['admin', 'trainer'],
  name: 'Session density map: busiest and idle weekday-hours in the next four weeks',
  summary:
    'Counts non-cancelled classes starting in each weekday-hour (Nairobi time) over the next 28 days, lists the busiest slots, and the Monday–Friday 08:00–17:00 hours with no class at all. Useful when placing new classes.',
  actions: [
    get('Density', '/api/v1/b4/capacity/density', tbl('busiest', 'slot|Weekday hour', 'classes|Classes'), {
      auto: true,
    }),
  ],
  init(ctx) {
    const { tz, DAY } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/capacity/density', { need: 'any', roles: ['admin', 'trainer'] }, r => {
      const g = new Map();
      const end = Date.now() + 28 * DAY;
      for (const s of ctx.kit.sessionsWhere(
        s =>
          !['cancelled', 'draft', 'archived'].includes(s.status) &&
          s.plannedStart >= Date.now() &&
          s.plannedStart <= end,
      )) {
        if (r.user.role !== 'admin' && !ctx.kit.mineOrAdmin(r, s)) continue;
        const p = tz.parts(s.plannedStart);
        const k = p.wd * 100 + p.hh;
        g.set(k, (g.get(k) || 0) + 1);
      }
      const lbl = k => `${tz.WD[Math.floor(k / 100)]} ${String(k % 100).padStart(2, '0')}:00`;
      const idle = [];
      for (let wd = 1; wd <= 5; wd++)
        for (let h = 8; h < 17; h++) if (!g.has(wd * 100 + h)) idle.push(lbl(wd * 100 + h));
      return {
        busiest: [...g]
          .map(([k, n]) => ({ slot: lbl(k), classes: n }))
          .sort((a, c) => c.classes - a.classes)
          .slice(0, 10),
        idleWorkingSlots: idle.length,
        idle: idle.slice(0, 40),
      };
    });
  },
});
