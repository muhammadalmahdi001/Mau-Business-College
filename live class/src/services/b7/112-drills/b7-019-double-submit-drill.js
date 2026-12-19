// B7-019: the same quiz attempt is submitted twice at the same instant; exactly one scoring must be recorded.
import {
  svc,
  act,
  drillGuard,
  drillLive,
  drillEnd,
  checkRow,
  drillCols,
  drillSummary,
  saveDrill,
  tokenFor,
  selfCall,
} from '../../../lib/b7.js';
export default svc({
  id: 'double-submit-drill',
  code: 'B7-019',
  group: 'drill7',
  order: 826,
  who: ['admin'],
  name: 'Double-submit drill: one quiz attempt submitted twice at once is scored exactly once',
  summary:
    'Creates a drill class with a 3-question quiz, lets one demo student begin an attempt, then sends two submissions simultaneously. Passes when both return success, exactly one is the first (not marked duplicate), one attempt row exists, and the stored score equals the score of the answers sent.',
  actions: [
    act(
      'run',
      'Run the drill',
      'POST',
      '/api/v1/b7/drill/double-submit',
      { type: 'table', rows: 'rows', cols: drillCols, note: 'verdict' },
      { who: ['admin'] },
    ),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b7/drill/double-submit', { need: 'admin' }, async r => {
      drillGuard(ctx);
      const t0 = Date.now();
      const d = drillLive(ctx, { students: ['ST005'], title: 'DRILL double submit' });
      const tok = tokenFor(ctx, 'ST005');
      const rows = [];
      try {
        const qz = ctx.db.t('quizzes').insert({
          sessionId: d.session.id,
          title: 'Drill quiz',
          kind: 'quiz',
          questions: Array.from({ length: 3 }, (_, j) => ({
            id: 'q' + (j + 1),
            text: 'Q' + (j + 1),
            type: 'single',
            options: ['a', 'b', 'c'].map((t, o) => ({ id: 'o' + (o + 1), text: t })),
            correct: ['o1'],
            points: 1,
          })),
          status: 'open',
          timeLimitSec: null,
          shuffle: false,
          createdBy: d.lead.id,
          drill: true,
        });
        const base = `/api/v1/sessions/${d.session.id}/quizzes/${qz.id}`;
        await selfCall(ctx, tok, 'POST', base + '/begin', {});
        const answers = { q1: ['o1'], q2: ['o2'], q3: ['o1'] };
        const [a, b] = await Promise.all([
          selfCall(ctx, tok, 'POST', base + '/submit', { answers }),
          selfCall(ctx, tok, 'POST', base + '/submit', { answers }),
        ]);
        const attempts = ctx.db
          .t('quiz_attempts')
          .where(x => x.quizId === qz.id && x.userId === d.students[0].id);
        const firsts = [a, b].filter(x => x.status === 200 && !x.body?.duplicate).length;
        rows.push(
          checkRow(
            'both submissions answered',
            '200 + 200',
            `${a.status} + ${b.status}`,
            a.status === 200 && b.status === 200,
          ),
          checkRow('exactly one counted as the first', 1, firsts, firsts === 1),
          checkRow('attempt rows', 1, attempts.length, attempts.length === 1),
          checkRow('stored score (2 of 3 correct)', 2, attempts[0]?.score, attempts[0]?.score === 2),
        );
      } finally {
        drillEnd(ctx, d.session.id);
      }
      const o = drillSummary(rows);
      saveDrill(ctx, 'double-submit', r, o, Date.now() - t0);
      return o;
    });
  },
});
