// B4-105: previews what every student's score would be if chosen questions were removed (for example items with negative discrimination), without changing any stored result.
import { svc, get, tbl, F } from '../../../lib/b4.js';
export default svc({
  id: 'rescore-simulator',
  code: 'B4-105',
  group: 'assessment2',
  order: 362,
  scope: 'session',
  who: ['teaching'],
  name: 'Rescore simulator: scores with chosen or negatively discriminating questions removed',
  summary:
    'For a quiz with 8+ submitted attempts, recomputes every student’s percentage with the listed questions excluded, or, when none are listed, with every item whose corrected item–rest correlation is negative excluded. Shows old and new percentage, the mean change and the pass-rate change at 50%. Preview only: nothing is saved.',
  actions: [
    get(
      'Simulate',
      '/api/v1/sessions/:sid/b4/rescore',
      tbl('students', 'name|Student', 'oldPct|Old %|pct', 'newPct|New %|pct', 'delta|Change'),
      {
        fields: [
          { name: 'quizId', label: 'Quiz id', type: 'text' },
          F.text('drop', 'Question ids to drop, comma separated (blank = negative-discrimination items)'),
        ],
        note: 'summary',
      },
    ),
  ],
  init(ctx) {
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/sessions/:sid/b4/rescore', { need: 'teaching' }, r => {
      const b = ctx.validate(r.query, { quizId: 'str:1..60', drop: 'str:0..200?' });
      const A = ctx.b3?.assess;
      ctx.kit.need(!!A, 503, 'assessment_engine_unavailable');
      const q = ctx.db.t('quizzes').get(b.quizId);
      ctx.kit.need(q && q.sessionId === r.session.id, 404, 'quiz_not_found');
      const g = A.grid(q);
      ctx.kit.need(g.attempts.length >= 8, 409, 'need_8_submitted_attempts');
      const drop = new Set(
        b.drop
          ? b.drop
              .split(',')
              .map(x => x.trim())
              .filter(Boolean)
          : A.items(q)
              .filter(i => i.disc !== null && i.disc < 0)
              .map(i => i.qid),
      );
      ctx.kit.need(drop.size > 0, 409, 'no_questions_to_drop');
      const pts = q.questions.map(it => it.points || 1);
      const tot = pts.reduce((a, x) => a + x, 0),
        tot2 = q.questions.reduce((a, it, j) => a + (drop.has(it.id) ? 0 : pts[j]), 0);
      ctx.kit.need(tot2 > 0, 409, 'cannot_drop_every_question');
      const rows = g.attempts
        .map((a, i) => {
          const got = g.rows[i].reduce((s, x, j) => s + x * pts[j], 0),
            got2 = g.rows[i].reduce((s, x, j) => s + (drop.has(q.questions[j].id) ? 0 : x * pts[j]), 0);
          return {
            name: ctx.kit.userName(a.userId),
            oldPct: stats.round((100 * got) / tot, 1),
            newPct: stats.round((100 * got2) / tot2, 1),
          };
        })
        .map(x => ({ ...x, delta: stats.round(x.newPct - x.oldPct, 1) }))
        .sort((a, c) => c.delta - a.delta);
      const pass = k => stats.pct(rows.filter(x => x[k] >= 50).length, rows.length);
      return {
        dropped: [...drop],
        students: rows,
        summary: `Dropping ${[...drop].join(', ')}: mean ${stats.round(stats.mean(rows.map(x => x.oldPct)), 1)}% → ${stats.round(stats.mean(rows.map(x => x.newPct)), 1)}%, pass rate ${pass('oldPct')}% → ${pass('newPct')}%. Nothing was saved.`,
      };
    });
  },
});
