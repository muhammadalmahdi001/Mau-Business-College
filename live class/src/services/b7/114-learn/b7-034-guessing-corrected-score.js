// B7-034: formula scoring for single-answer questions: right answers minus wrong answers divided by (options − 1), blanks free.
import { svc, get, tbl, F, round } from '../../../lib/b7.js';
export default svc({
  id: 'guessing-corrected-score',
  code: 'B7-034',
  group: 'learn7',
  order: 842,
  scope: 'session',
  who: ['teaching'],
  name: 'Guessing-corrected scores: formula scoring that removes the expected gain from blind guessing',
  summary:
    'For each student: R right, W wrong, blank answers ignored; corrected = R − W/(k−1) with k the number of options of each question, floored at zero. Shown beside the raw score so a trainer can see who gained from guessing. Only single-answer questions are corrected; multi-answer questions keep their raw marks.',
  actions: [
    get(
      'Corrected scores',
      '/api/v1/sessions/:sid/b7/corrected-scores',
      tbl(
        'rows',
        'name|Student',
        'right|Right',
        'wrong|Wrong',
        'blank|Blank',
        'raw|Raw',
        'corrected|Corrected',
        'gain|Guessing gain',
      ),
      { auto: true, fields: [F.text('quizId', 'Quiz id', { optional: false })] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b7/corrected-scores', { need: 'teaching' }, r => {
      const q = ctx.db.t('quizzes').get(r.query.quizId);
      if (!q || q.sessionId !== r.session.id) throw new ctx.HttpError(404, 'quiz_not_found');
      const A = ctx.b3.assess;
      const rows = A.attempts(q)
        .map(a => {
          let right = 0,
            wrong = 0,
            blank = 0,
            pen = 0,
            multi = 0;
          for (const it of q.questions) {
            const ans = [].concat(a.answers?.[it.id] ?? []);
            if (it.correct.length !== 1) {
              if (A.isRight(it, ans)) multi += it.points;
              continue;
            }
            if (!ans.length) {
              blank++;
              continue;
            }
            if (A.isRight(it, ans)) right += it.points;
            else {
              wrong++;
              pen += it.points / Math.max(1, it.options.length - 1);
            }
          }
          const raw = right + multi,
            corrected = Math.max(0, raw - pen);
          return {
            userId: a.userId,
            name: ctx.kit.userName(a.userId),
            right,
            wrong,
            blank,
            raw: round(raw, 2),
            corrected: round(corrected, 2),
            gain: round(raw - corrected, 2),
          };
        })
        .sort((a, b) => b.gain - a.gain);
      return { quizId: q.id, rows };
    });
  },
});
