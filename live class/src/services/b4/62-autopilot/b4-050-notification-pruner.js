// B4-050: deletes old read notifications in bounded batches so the notification table cannot grow without limit.
import { autoUi } from '../../../core/kit.js';
const DEF = { keepDays: 90, batch: 500 };
export default {
  id: 'notification-pruner',
  order: 265,
  group: 'autopilot2',
  codes: {
    'B4-050': ['B', 'Notification pruner: read notifications older than N days removed in bounded batches'],
  },
  ui: autoUi('notification-pruner', {
    title: 'Notification pruner',
    summary:
      'Removes notifications that are marked read and older than the retention days, at most one batch per run. Unread notifications are never removed. The ledger records how many were pruned.',
    def: DEF,
    labels: { keepDays: 'Keep read notifications for (days)', batch: 'Max removed per run' },
    rows: 'preview',
    cols: [
      { key: 'eligible', label: 'Eligible now' },
      { key: 'total', label: 'Total stored' },
    ],
    who: ['admin'],
  }),
  init(ctx) {
    const N = () => ctx.db.t('notifications');
    const old = c => N().where(n => n.read && Date.now() - n.createdAt > c.keepDays * 86400000);
    ctx.kit.auto('notification-pruner', DEF, {
      ranges: { keepDays: '7..3650', batch: '10..5000' },
      title: 'Notification pruner',
      every: [
        3600000,
        c => {
          const list = old(c).slice(0, c.batch);
          for (const n of list) N().remove(n.id);
          if (list.length) ctx.kit.audit('b4.notifications.pruned', { removed: list.length });
          return { removed: list.length };
        },
      ],
      extra: (r, c) => ({ preview: [{ eligible: old(c).length, total: N().count() }] }),
    });
  },
};
