// B5-092: notifications whose e-mail channel is still queued after N minutes, grouped by type, plus the share skipped by user preference.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'email-delivery-backlog',
  code: 'B5-092',
  group: 'comms3',
  order: 446,
  who: ['admin'],
  name: 'E-mail delivery backlog: queued too long, by notification type',
  summary:
    'Counts each notification’s e-mail channel status per type: delivered, queued, skipped (user opted out) and anything else. Queued items older than the limit (default 60 minutes) are the backlog — usually a stuck mail job or a failing SMTP relay.',
  actions: [
    get(
      'Backlog',
      '/api/v1/b5/comms/email-backlog',
      tbl(
        'rows',
        'type|Type',
        'total|Total',
        'queuedOld|Queued past limit',
        'skipped|Skipped (opt-out)',
        'other|Other status',
      ),
      { fields: [F.num('limit', 'Limit (min)', 60)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/comms/email-backlog', { need: 'admin' }, r => {
      const lim = Math.max(1, Number(r.query.limit) || 60) * 60000,
        now = Date.now();
      const by = new Map();
      for (const n of ctx.db.t('notifications').all()) {
        const e = n.channels?.email;
        if (!e) continue;
        const x = by.get(n.type) || { total: 0, queuedOld: 0, skipped: 0, other: 0 };
        x.total++;
        if (e === 'queued') {
          if (now - n.createdAt > lim) x.queuedOld++;
        } else if (e === 'skipped') x.skipped++;
        else if (e !== 'sent' && e !== 'delivered') x.other++;
        by.set(n.type, x);
      }
      const rows = [...by].map(([type, x]) => ({ type, ...x })).sort((a, b) => b.queuedOld - a.queuedOld);
      return {
        rows,
        backlog: rows.reduce((a, x) => a + x.queuedOld, 0),
        pendingJobs: ctx.db.t('jobs').count(j => j.name === 'email' && j.status !== 'done'),
      };
    });
  },
});
