// B5-063: a student's interactions per class beside the median of the students who attended that class (numbers only).
import { svc, get, tbl, F, lib } from '../../../lib/b5.js';
export default svc({
  id: 'my-engagement-vs-median',
  code: 'B5-063',
  group: 'student',
  order: 384,
  who: ['student'],
  name: 'My participation: my interactions vs the class median',
  summary:
    'For each class you attended: how many times you chatted, answered polls, asked questions, reacted or raised a hand, next to the median of everyone who attended. Helps you see whether you take part as much as you think.',
  actions: [
    get(
      'My participation',
      '/api/v1/b5/student/engagement',
      tbl(
        'rows',
        'title|Class',
        'at|Date|time',
        'mine|My interactions',
        'median|Class median',
        'band|Compared',
      ),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route('GET', '/api/v1/b5/student/engagement', { need: 'any', roles: ['student'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.studentScope(r, b.cohortId);
      const rows = [];
      for (const s of ctx.kit.endedSessions({ cohortId: b.cohortId })) {
        const att = ctx.kit.attendanceOf(s.id).filter(a => ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a)));
        if (!att.some(a => a.userId === r.user.id)) continue;
        const I = D.interactions(s.id);
        const med = ctx.kit.stats.median(att.map(a => I.get(a.userId) || 0));
        const mine = I.get(r.user.id) || 0;
        rows.push({
          title: ctx.kit.cls(s).title,
          at: s.actualStart || s.plannedStart,
          mine,
          median: med,
          band: mine > med ? 'above' : mine < med ? 'below' : 'same as median',
        });
      }
      return { rows };
    });
  },
});
