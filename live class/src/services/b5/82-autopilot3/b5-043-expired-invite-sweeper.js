// B5-043: autonomous: invites that expired more than N days ago are removed in bounded batches, with the count written to the audit ledger.
import { autoUi } from '../../../core/kit.js';
const DEF = { graceDays: 7, batch: 200 };
export default {
  id: 'expired-invite-sweeper',
  order: 353,
  group: 'autopilot3',
  codes: { 'B5-043': ['B', 'Expired invite sweeper: old expired invites removed in bounded batches'] },
  ui: autoUi('expired-invite-sweeper', {
    title: 'Expired invite sweeper',
    summary:
      'Invites whose expiry passed more than the grace days ago are deleted, at most one batch per run, so the store does not grow with dead links. Unexpired and recently expired invites (still useful for support questions) are never touched.',
    def: DEF,
    labels: { graceDays: 'Grace after expiry (days)', batch: 'Max deletions per run' },
    rows: 'stats',
    cols: [
      { key: 'label', label: 'Measure' },
      { key: 'n', label: 'Count' },
    ],
  }),
  init(ctx) {
    const old = c => ctx.db.t('invites').where(i => i.exp && Date.now() - i.exp > c.graceDays * 86400000);
    ctx.kit.auto('expired-invite-sweeper', DEF, {
      ranges: { graceDays: '1..365', batch: '1..5000' },
      title: 'Expired invite sweeper',
      every: [
        6 * 3600000,
        c => {
          const l = old(c).slice(0, c.batch);
          for (const i of l) ctx.db.t('invites').remove(i.id);
          if (l.length) ctx.kit.audit('b5.invites.swept', { removed: l.length, graceDays: c.graceDays });
          return { removed: l.length };
        },
      ],
      extra: (r, c) => ({
        stats: [
          { label: 'Total invites', n: ctx.db.t('invites').count() },
          { label: 'Eligible for removal', n: old(c).length },
        ],
      }),
    });
  },
};
