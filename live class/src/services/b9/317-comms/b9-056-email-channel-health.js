// B9-056: e-mail delivery states of recent notifications and the age of the oldest still-queued one.
import { rpt, pctOf, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'email-channel-health',
  code: 'B9-056',
  group: 'comms9',
  order: 2056,
  who: ['admin'],
  path: '/api/v1/b9/comms/email-health',
  name: 'E-mail channel health: queued, delivered, failed and skipped',
  summary:
    'Counts notifications by e-mail state (queued, delivered, failed, skipped) over the window and reports the age in minutes of the oldest queued message. A growing queued share with an old oldest item means the mail job is stuck, not that people have no mail.',
  fields: [{ name: 'days', label: 'Days', type: 'number', default: 7, optional: true }],
  cols: [
    { key: 'state', label: 'E-mail state' },
    { key: 'count', label: 'Messages' },
    { key: 'sharePct', label: 'Share (%)' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.days, 7, 1, 90) * 86400000,
      now = Date.now();
    const m = {};
    let oldest = null,
      n = 0;
    for (const x of ctx.db.t('notifications').where(x => x.createdAt >= since)) {
      const st = x.emailStatus || x.channels?.email || 'none';
      m[st] = (m[st] || 0) + 1;
      n++;
      if (st === 'queued' && (oldest === null || x.createdAt < oldest)) oldest = x.createdAt;
    }
    const rows = Object.entries(m)
      .map(([k, v]) => ({ state: k, count: v, sharePct: pctOf(v, n) }))
      .sort((a, b) => b.count - a.count);
    const age = oldest === null ? null : Math.round((now - oldest) / 60000);
    return {
      rows,
      oldestQueuedMin: age,
      summary: `${n} notification(s); oldest queued e-mail: ${age === null ? 'none' : age + ' min'}.`,
    };
  },
});
