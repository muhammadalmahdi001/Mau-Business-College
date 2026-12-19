// B4-082: validates a quiz's questions before it is opened: answer key present and valid, options distinct, points positive.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'quiz-key-validator',
  code: 'B4-082',
  group: 'quality',
  order: 318,
  scope: 'session',
  who: ['teaching'],
  name: 'Quiz key validator: answer key, options and points checked before opening',
  summary:
    'For each quiz of the class: every question must have at least 2 options, distinct option texts, at least one correct id that exists among the options, a single-answer question must have exactly one correct id, and points above zero. Lists each problem by quiz and question.',
  actions: [
    get(
      'Validate quizzes',
      '/api/v1/sessions/:sid/b4/quiz-validate',
      tbl('problems', 'quiz|Quiz', 'status|Status', 'qid|Question', 'problem|Problem'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b4/quiz-validate', { need: 'teaching' }, r => {
      const out = [];
      let nq = 0;
      const qs = ctx.db.t('quizzes').where(q => q.sessionId === r.session.id);
      for (const q of qs)
        for (const it of q.questions || []) {
          nq++;
          const add = problem => out.push({ quiz: q.title, status: q.status, qid: it.id, problem });
          const ids = (it.options || []).map(o => o.id),
            txt = (it.options || []).map(o => String(o.text).trim().toLowerCase());
          if (ids.length < 2) add('fewer than 2 options');
          if (new Set(txt).size !== txt.length) add('duplicate option text');
          const cor = [].concat(it.correct ?? []);
          if (!cor.length) add('no correct answer set');
          else if (cor.some(c => !ids.includes(c))) add('correct id not among the options');
          if (it.type === 'single' && cor.length > 1) add('single-answer question with several correct ids');
          if (!(it.points > 0)) add('points not above zero');
        }
      return { quizzes: qs.length, questions: nq, problems: out };
    });
  },
});
