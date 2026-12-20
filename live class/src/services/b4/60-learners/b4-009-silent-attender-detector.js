// B4-009: students who attend but never interact in any attended class of the window.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'silent-attender-detector',
  code: 'B4-009',
  group: 'learners',
  order: 218,
  name: 'Silent attenders: present in 3+ classes, zero interactions across all of them',
  summary:
    'Over the last N ended classes, lists students who attended at least 3 of them yet recorded no chat message, poll answer, question, reaction or hand raise in any. Camera-off listening is legitimate; this only tells the trainer whom to invite in gently. Staff only.',
  actions: [
    get(
      'Detect',
      '/api/v1/b4/learners/silent',
      tbl('students', 'name|Student', 'attended|Classes attended', 'interactions|Interactions'),
      { fields: [F.cohort({}), F.num('window', 'Look at last N classes', 6)] },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route('GET', '/api/v1/b4/learners/silent', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40', window: 'int:3..30?' });
      ctx.kit.needCohort(r, b.cohortId);
      const list = D.endedOf(b.cohortId).slice(-(b.window || 6));
      const att = new Map(),
        inter = new Map();
      for (const s of list) {
        const I = D.interactions(s.id);
        for (const a of ctx.kit.attendanceOf(s.id))
          if (D.attended(ctx.kit.statusOf(a))) {
            att.set(a.userId, (att.get(a.userId) || 0) + 1);
            inter.set(a.userId, (inter.get(a.userId) || 0) + (I.get(a.userId) || 0));
          }
      }
      return {
        students: [...att]
          .filter(([u, n]) => n >= 3 && !inter.get(u))
          .map(([u, n]) => ({ name: ctx.kit.userName(u), attended: n, interactions: 0 }))
          .sort((a, c) => c.attended - a.attended),
        classesLooked: list.length,
      };
    });
  },
});
