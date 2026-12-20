// B7-042: does a question get harder just because it comes later in the quiz? Difficulty is compared with position across fixed-order quizzes.
import { svc, get, F, round } from '../../../lib/b7.js';
export default svc({
  id: 'item-position-effect',
  code: 'B7-042',
  group: 'learn7',
  order: 850,
  who: ['trainer', 'admin'],
  name: 'Item position effect: slope of difficulty against question position (fatigue or time pressure)',
  summary:
    'Only quizzes with fixed question order (shuffle off), at least 5 questions and 8 attempts count. Each question’s share correct minus its quiz mean is regressed on relative position (0 first, 1 last). A clearly negative slope suggests fatigue or running out of time; the result is pooled and shown with the number of questions used. Shuffled quizzes are excluded because position differs per student.',
  actions: [
    get(
      'Position effect',
      '/api/v1/b7/analytics/item-position',
      { type: 'kv', path: 'result' },
      { auto: true, fields: [F.cohort({ optional: true })] },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b7/analytics/item-position',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const A = ctx.b3.assess;
        const xs = [],
          ys = [];
        let quizzes = 0;
        for (const q of ctx.db
          .t('quizzes')
          .where(
            q =>
              !q.shuffle && q.kind !== 'quick' && q.status !== 'draft' && !q.drill && q.questions.length >= 5,
          )) {
          const s = ctx.db.t('sessions').get(q.sessionId);
          const c = s && ctx.db.t('classes').get(s.classId);
          if (
            !c ||
            (r.query.cohortId && c.cohortId !== r.query.cohortId) ||
            !ctx.kit.canSeeCohort(r.user, c.cohortId)
          )
            continue;
          const at = A.attempts(q);
          if (at.length < 8) continue;
          quizzes++;
          const p = q.questions.map(
            it => at.filter(a => A.isRight(it, a.answers?.[it.id])).length / at.length,
          );
          const m = p.reduce((x, y) => x + y, 0) / p.length;
          p.forEach((v, i) => {
            xs.push(i / (p.length - 1));
            ys.push(v - m);
          });
        }
        if (xs.length < 10)
          return {
            result: {
              quizzes,
              questions: xs.length,
              slope: null,
              reading: 'Not enough fixed-order quizzes yet',
            },
          };
        const mx = xs.reduce((a, b) => a + b, 0) / xs.length,
          my = ys.reduce((a, b) => a + b, 0) / ys.length;
        let nu = 0,
          de = 0;
        xs.forEach((x, i) => {
          nu += (x - mx) * (ys[i] - my);
          de += (x - mx) ** 2;
        });
        const slope = de ? nu / de : 0;
        return {
          result: {
            quizzes,
            questions: xs.length,
            slope: round(slope, 3),
            reading:
              slope < -0.1
                ? 'Later questions are clearly harder: check time and fatigue'
                : slope > 0.1
                  ? 'Later questions are easier: check question order'
                  : 'No notable position effect',
          },
        };
      },
    );
  },
});
