// B4-044: closes polls still open after their class ended, using the normal poll close so results are fixed.
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 10 };
export default {
  id: 'abandoned-poll-closer',
  order: 259,
  group: 'autopilot2',
  codes: {
    'B4-044': [
      'B',
      'Abandoned-poll closer: open polls of ended classes closed through the normal close path',
    ],
  },
  ui: autoUi('abandoned-poll-closer', {
    title: 'Abandoned-poll closer',
    summary:
      'Polls still “open” more than N minutes after the class ended are closed via the same function trainers use (so scoring and results are finalised), attributed to “system”.',
    def: DEF,
    labels: { afterMin: 'Close after class end (min)' },
    rows: 'open',
    cols: [
      { key: 'title', label: 'Poll' },
      { key: 'klass', label: 'Class' },
    ],
  }),
  init(ctx) {
    const find = c =>
      ctx.db
        .t('polls')
        .where(p => p.status === 'open')
        .map(p => ({ p, s: ctx.db.t('sessions').get(p.sessionId) }))
        .filter(
          x =>
            x.s &&
            ['ended', 'archived'].includes(x.s.status) &&
            x.s.actualEnd &&
            Date.now() - x.s.actualEnd >= c.afterMin * 60000,
        );
    ctx.kit.auto('abandoned-poll-closer', DEF, {
      ranges: { afterMin: '1..1440' },
      title: 'Abandoned-poll closer',
      every: [
        120000,
        c => {
          let closed = 0;
          for (const x of find(c)) {
            try {
              ctx.polls.close(x.p.id, 'system');
            } catch {
              ctx.db.t('polls').update(x.p.id, { status: 'closed' });
            }
            closed++;
          }
          return { closed };
        },
      ],
      extra: (r, c) => ({
        open: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(x => ({ title: x.p.title, klass: ctx.kit.cls(x.s)?.title })),
      }),
    });
  },
};
