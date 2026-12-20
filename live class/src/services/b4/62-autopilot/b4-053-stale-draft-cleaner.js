// B4-053: cancels draft classes whose planned start has long passed so they stop cluttering schedules and clash checks.
import { autoUi } from '../../../core/kit.js';
const DEF = { graceDays: 7 };
export default {
  id: 'stale-draft-cleaner',
  order: 268,
  group: 'autopilot2',
  codes: {
    'B4-053': [
      'B',
      'Stale-draft cleaner: draft sessions long past their planned start cancelled with a reason',
    ],
  },
  ui: autoUi('stale-draft-cleaner', {
    title: 'Stale-draft cleaner',
    summary:
      'Sessions still in “draft” whose planned start was more than the grace days ago are moved to “cancelled” (reason stale_draft) through the state machine, and the ledger records each. Scheduled, live and ended sessions are never touched.',
    def: DEF,
    labels: { graceDays: 'Grace after planned start (days)' },
    rows: 'stale',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'plannedStart', label: 'Planned start', fmt: 'time' },
    ],
    who: ['admin'],
  }),
  init(ctx) {
    const find = c =>
      ctx.kit.sessionsWhere(
        s => s.status === 'draft' && Date.now() - s.plannedStart > c.graceDays * 86400000,
      );
    ctx.kit.auto('stale-draft-cleaner', DEF, {
      ranges: { graceDays: '1..365' },
      title: 'Stale-draft cleaner',
      every: [
        3600000,
        c => {
          let n = 0;
          for (const s of find(c)) {
            try {
              ctx.sm.transition(s, 'cancelled', { reason: 'stale_draft', actor: 'system' });
              ctx.kit.audit('b4.draft.cancelled', { sessionId: s.id }, { sessionId: s.id });
              n++;
            } catch {
              /* leave as is */
            }
          }
          return { cancelled: n };
        },
      ],
      extra: (r, c) => ({
        stale: find(c).map(s => ({ title: ctx.kit.cls(s).title, plannedStart: s.plannedStart })),
      }),
    });
  },
};
