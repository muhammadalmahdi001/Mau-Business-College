// B5-061: where a student's average lateness sits among classmates, shown only as a percentile and the cohort median (no names).
import { svc, get, kv, F } from '../../../lib/b5.js';
export default svc({
  id: 'punctuality-percentile',
  code: 'B5-061',
  group: 'student',
  order: 382,
  who: ['student'],
  name: 'My punctuality: average minutes late and percentile among classmates',
  summary:
    'Average minutes between planned start and your first admission over classes you attended, compared with classmates who attended at least 3. Shows the share of classmates who arrive later than you; nobody else is identified.',
  actions: [get('My punctuality', '/api/v1/b5/student/punctuality', kv(), { fields: [F.cohort({})] })],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/student/punctuality', { need: 'any', roles: ['student'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.studentScope(r, b.cohortId);
      const by = new Map();
      for (const s of ctx.kit.endedSessions({ cohortId: b.cohortId }))
        for (const a of ctx.kit.attendanceOf(s.id)) {
          if (!ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a))) continue;
          const m = ctx.kit.lateMin(s, a);
          if (m === null) continue;
          (by.get(a.userId) || by.set(a.userId, []).get(a.userId)).push(m);
        }
      const avg = new Map(
        [...by]
          .filter(([, l]) => l.length >= 3)
          .map(([u, l]) => [u, l.reduce((x, y) => x + y, 0) / l.length]),
      );
      const me = avg.get(r.user.id);
      if (me === undefined) return { note: 'You need at least 3 attended classes.', classmates: avg.size };
      const others = [...avg].filter(([u]) => u !== r.user.id).map(([, v]) => v);
      const later = others.filter(v => v > me).length;
      return {
        myAvgMinLate: Math.round(me * 10) / 10,
        cohortMedianMinLate: Math.round(10 * ctx.kit.stats.median([...avg.values()])) / 10,
        arriveLaterThanMePct: others.length ? Math.round((1000 * later) / others.length) / 10 : null,
        classmatesCompared: others.length,
      };
    });
  },
});
