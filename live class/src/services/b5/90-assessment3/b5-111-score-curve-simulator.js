// B5-111: previews a linear shift of a quiz's scores to reach a target mean (capped), showing mean, pass rate and top/bottom before and after. Nothing is saved.
import { svc, get, kv } from '../../../lib/b5.js';
export default svc({
  id: 'score-curve-simulator',
  code: 'B5-111',
  group: 'assessment3',
  order: 505,
  who: ['trainer', 'admin'],
  name: 'Score curve simulator: preview a shift before deciding',
  summary:
    'Shifts every score by (target mean − current mean), limited to ±15 points and clamped to 0–100, then reports mean, pass rate and the number who would cross the pass mark. Purely a preview so a trainer can see whether curving would help many students or just inflate marks.',
  actions: [
    get('Simulate', '/api/v1/b5/assessment/curve', kv(), {
      fields: [
        { name: 'quizId', label: 'Quiz id', type: 'text' },
        { name: 'target', label: 'Target mean %', type: 'number', default: 65 },
        { name: 'pass', label: 'Pass mark %', type: 'number', default: 50, optional: true },
      ],
    }),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/assessment/curve', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { quizId: 'str:1..64', target: 'num:1..100', pass: 'num:1..100?' });
      const q = ctx.db.t('quizzes').get(b.quizId);
      ctx.kit.need(q, 404, 'quiz_not_found');
      const s = ctx.db.t('sessions').get(q.sessionId);
      ctx.kit.need(s && ctx.kit.mineOrAdmin(r, s), 403, 'not_your_quiz');
      const pass = b.pass ?? 50;
      const p = ctx.db
        .t('quiz_attempts')
        .where(a => a.quizId === q.id && a.submittedAt && a.max > 0)
        .map(a => Math.max(0, Math.min(100, (100 * a.score) / a.max)));
      ctx.kit.need(p.length >= 3, 409, 'need_3_attempts');
      const mean = p.reduce((x, y) => x + y, 0) / p.length;
      const shift = Math.max(-15, Math.min(15, b.target - mean));
      const after = p.map(x => Math.max(0, Math.min(100, x + shift)));
      const m2 = after.reduce((x, y) => x + y, 0) / p.length;
      const r1 = x => Math.round(x * 10) / 10;
      return {
        attempts: p.length,
        shiftApplied: r1(shift),
        capped: Math.abs(b.target - mean) > 15,
        meanBefore: r1(mean),
        meanAfter: r1(m2),
        passRateBefore: r1((100 * p.filter(x => x >= pass).length) / p.length),
        passRateAfter: r1((100 * after.filter(x => x >= pass).length) / p.length),
        crossPass: after.filter((x, i) => x >= pass && p[i] < pass).length,
        reachedCeiling: after.filter(x => x >= 100).length,
      };
    });
  },
});
