// B7-033: a draft quiz is built from the bank to a blueprint (how many questions per outcome and difficulty), never repeating a question already used in the class.
import { svc, act, kv, F, round } from '../../../lib/b7.js';
export default svc({
  id: 'blueprint-quiz-assembler',
  code: 'B7-033',
  group: 'learn7',
  order: 841,
  scope: 'session',
  who: ['teaching'],
  name: 'Blueprint quiz assembler: a draft quiz built from bank questions to an outcome and difficulty blueprint',
  summary:
    'Give a blueprint as lines “outcome:band:count” (outcome or band may be * for any), for example “networks:medium:3” and “*:hard:2”. The assembler picks the most discriminating unused items for each line, skips questions already used in this class, and saves a draft quiz. Shortfalls are reported; nothing is opened to students.',
  actions: [
    act('build', 'Assemble draft quiz', 'POST', '/api/v1/sessions/:sid/b7/assemble', kv(), {
      who: ['teaching'],
      fields: [
        F.text('title', 'Quiz title', { optional: false }),
        { name: 'blueprint', label: 'Blueprint lines (outcome:band:count)', type: 'lines', optional: false },
        F.num('minDisc', 'Minimum discrimination', 0.1),
        F.cohort({ optional: true }),
      ],
    }),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/sessions/:sid/b7/assemble', { need: 'teaching', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        title: 'str:3..200',
        blueprint: 'arr:1..20',
        minDisc: 'num:-1..1?',
        cohortId: 'str:1..60?',
      });
      const lines = b.blueprint.map(l => {
        const [o, bd, c] = String(l)
          .split(':')
          .map(x => x.trim());
        const n = Math.max(1, Math.min(30, parseInt(c, 10) || 0));
        if (!n || !['*', 'easy', 'medium', 'hard'].includes(bd))
          throw new ctx.HttpError(400, 'bad_blueprint_line', { line: l });
        return { outcome: o === '*' ? null : o.toLowerCase(), band: bd === '*' ? null : bd, n };
      });
      const cohortId = b.cohortId || r.cls.cohortId;
      const bank = ctx.b7.bank({ cohortId: undefined }).filter(i => (i.disc ?? 0) >= (b.minDisc ?? 0.1));
      const usedHere = new Set(
        ctx.db
          .t('quizzes')
          .where(q => q.sessionId === r.session.id)
          .flatMap(q => q.questions.map(x => (x.text || '').trim().toLowerCase())),
      );
      const picked = [],
        shortfalls = [],
        taken = new Set();
      for (const ln of lines) {
        const pool = bank.filter(
          i =>
            !taken.has(i.id) &&
            !usedHere.has((i.text || '').trim().toLowerCase()) &&
            (!ln.outcome || i.outcome === ln.outcome) &&
            (!ln.band || i.band === ln.band),
        );
        const pick = pool.slice(0, ln.n);
        pick.forEach(i => {
          taken.add(i.id);
          picked.push(i);
        });
        if (pick.length < ln.n)
          shortfalls.push({
            line: `${ln.outcome || '*'}:${ln.band || '*'}`,
            wanted: ln.n,
            found: pick.length,
          });
      }
      if (!picked.length) throw new ctx.HttpError(409, 'no_matching_items', { shortfalls });
      const questions = picked.map((i, k) => ({
        id: 'q' + (k + 1),
        text: i.text,
        type: i.type,
        options: i.options,
        correct: i.correct,
        points: i.points || 1,
      }));
      const quiz = ctx.db.t('quizzes').insert({
        sessionId: r.session.id,
        title: b.title,
        kind: 'quiz',
        questions,
        timeLimitSec: null,
        status: 'draft',
        shuffle: true,
        createdBy: r.user.id,
        assembledFromBank: true,
      });
      ctx.log.audit(
        r,
        'b7.quiz.assembled',
        { quizId: quiz.id, items: questions.length, shortfalls: shortfalls.length },
        quiz.id,
      );
      return {
        quizId: quiz.id,
        questions: questions.length,
        avgP: round(picked.reduce((s, i) => s + i.p, 0) / picked.length, 2),
        shortfalls,
        note: 'Saved as a draft; review it before opening.',
      };
    });
  },
});
