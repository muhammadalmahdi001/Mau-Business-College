// B5-068: hours a student actually attended in the last 7 days and hours of classes scheduled in the next 7 days.
import { svc, get, kv } from '../../../lib/b5.js';
export default svc({
  id: 'weekly-time-estimate',
  code: 'B5-068',
  group: 'student',
  order: 389,
  who: ['student'],
  name: 'My week in hours: attended last 7 days, scheduled next 7 days',
  summary:
    'Sums your recorded attended time (from the attendance engine) for classes in the last week and the planned length of classes you may attend in the coming week, with the busiest day, so you can plan study time around live classes.',
  actions: [get('My week', '/api/v1/b5/student/week-hours', kv(), { auto: true })],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/student/week-hours', { need: 'any', roles: ['student'] }, r => {
      const now = Date.now();
      let ms = 0,
        n = 0;
      for (const v of ctx.kit.visibleSessions(r.user)) {
        const s = ctx.db.t('sessions').get(v.id);
        if (s?.status === 'ended' && s.actualEnd >= now - 7 * 86400000) {
          const a = ctx.kit.attendanceOf(s.id).find(x => x.userId === r.user.id);
          if (a?.computed?.attendedMs) {
            ms += a.computed.attendedMs;
            n++;
          }
        }
      }
      const by = {};
      let plan = 0,
        c = 0;
      for (const v of ctx.kit
        .visibleSessions(r.user)
        .filter(
          x =>
            ['scheduled', 'draft'].includes(x.status) &&
            x.plannedStart > now &&
            x.plannedStart < now + 7 * 86400000,
        )) {
        const d = ctx.kit.tz.dayKey(v.plannedStart);
        const h = (v.plannedEnd - v.plannedStart) / 3600000;
        by[d] = (by[d] || 0) + h;
        plan += h;
        c++;
      }
      const busiest = Object.entries(by).sort((a, b) => b[1] - a[1])[0];
      return {
        attendedHoursLast7d: Math.round(ms / 360000) / 10,
        classesAttendedLast7d: n,
        scheduledHoursNext7d: Math.round(plan * 10) / 10,
        classesNext7d: c,
        busiestDay: busiest ? { day: busiest[0], hours: Math.round(busiest[1] * 10) / 10 } : null,
      };
    });
  },
});
