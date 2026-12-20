// B5-062: the student's next scheduled class with start time, when the room opens, lead, published materials and any quiz prepared.
import { svc, get, kv } from '../../../lib/b5.js';
export default svc({
  id: 'next-class-card',
  code: 'B5-062',
  group: 'student',
  order: 383,
  who: ['student'],
  name: 'Next class card: when, who, what to prepare',
  summary:
    'Finds your earliest upcoming class you may attend and shows the start time, when you can enter (start minus the class’s early-join window), the lead, how many materials are published and whether a quiz or poll is already prepared.',
  actions: [get('Next class', '/api/v1/b5/student/next-class', kv(), { auto: true })],
  init(ctx) {
    const T = n => ctx.db.t(n);
    ctx.route('GET', '/api/v1/b5/student/next-class', { need: 'any', roles: ['student'] }, r => {
      const now = Date.now();
      const v = ctx.kit
        .visibleSessions(r.user)
        .filter(x => ['scheduled', 'draft'].includes(x.status) && x.plannedStart > now)
        .sort((a, b) => a.plannedStart - b.plannedStart)[0];
      if (!v) return { next: null };
      const s = T('sessions').get(v.id),
        k = ctx.kit.cls(s);
      const early = k.policy?.earlyMin ?? 10;
      return {
        next: {
          title: k.title,
          startsAt: s.plannedStart,
          opensAt: s.plannedStart - early * 60000,
          startsInMin: Math.round((s.plannedStart - now) / 60000),
          lead: ctx.kit.userName(ctx.kit.leadIdOf(s)),
          materials: T('materials').count(m => m.sessionId === s.id && m.status === 'published'),
          quizPrepared: T('quizzes').count(q => q.sessionId === s.id) > 0,
          outcomes: k.outcomes || [],
        },
      };
    });
  },
});
