// B4-043: closes quizzes still open long after their class ended so late attempts cannot accumulate unnoticed.
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 30 };
export default {
  id: 'abandoned-quiz-closer',
  order: 258,
  group: 'autopilot2',
  codes: {
    'B4-043': [
      'B',
      'Abandoned-quiz closer: open quizzes of ended classes closed after N minutes, recorded in the ledger',
    ],
  },
  ui: autoUi('abandoned-quiz-closer', {
    title: 'Abandoned-quiz closer',
    summary:
      'Quizzes whose status is still “open” more than N minutes after their class ended are set to “closed” by the system, with a ledger entry. Attempts already submitted are untouched; timed attempts keep their own deadline.',
    def: DEF,
    labels: { afterMin: 'Close after class end (min)' },
    rows: 'open',
    cols: [
      { key: 'title', label: 'Quiz' },
      { key: 'klass', label: 'Class' },
      { key: 'overdueMin', label: 'Minutes past threshold' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const out = [];
      for (const q of ctx.db.t('quizzes').where(q => q.status === 'open')) {
        const s = ctx.db.t('sessions').get(q.sessionId);
        if (!s || !['ended', 'archived'].includes(s.status) || !s.actualEnd) continue;
        const over = (Date.now() - s.actualEnd) / 60000 - c.afterMin;
        if (over >= 0)
          out.push({ q, s, title: q.title, klass: ctx.kit.cls(s)?.title, overdueMin: Math.round(over) });
      }
      return out;
    };
    ctx.kit.auto('abandoned-quiz-closer', DEF, {
      ranges: { afterMin: '5..1440' },
      title: 'Abandoned-quiz closer',
      every: [
        120000,
        c => {
          let closed = 0;
          for (const x of find(c)) {
            ctx.db
              .t('quizzes')
              .update(x.q.id, { status: 'closed', closedBy: 'system', closedAt: Date.now() });
            ctx.kit.audit('b4.quiz.autoclosed', { quizId: x.q.id }, { sessionId: x.s.id });
            closed++;
          }
          return { closed };
        },
      ],
      extra: (r, c) => ({
        open: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ q, s, ...x }) => x),
      }),
    });
  },
};
