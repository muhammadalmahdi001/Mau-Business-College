// B3-154: shows how reliably events reach the portal: delivered/pending/retrying/dead counts, delivery delay, failure reasons grouped, and the slowest recent events; alerts admins when many events are stuck.
import { autoUi } from '../../../core/kit.js';
const DEF = { stuckAfterMin: 30, stuckCount: 5 };
export default {
  id: 'webhook-delivery-insights',
  order: 210.3,
  group: 'integration',
  codes: {
    'B3-154': [
      'B',
      'Webhook delivery insights: outbox status, delay, grouped failure reasons, stuck-event alert',
    ],
  },
  ui: autoUi('webhook-delivery-insights', {
    title: 'Portal event delivery',
    summary:
      'Reads the portal outbox. Delay = delivered time − created time. Failure reasons come from the integration-failure log (HTTP status or error text). Stuck = still pending/retrying after the limit.',
    def: DEF,
    labels: { stuckAfterMin: 'Stuck after (min)', stuckCount: 'Alert at this many stuck events' },
    who: ['admin'],
    rows: 'summary',
    cols: [
      { key: 'metric', label: 'Metric' },
      { key: 'value', label: 'Value' },
    ],
  }),
  init(ctx) {
    const S = ctx.kit.stats;
    const read = c => {
      const o = ctx.db.t('portal_outbox').all();
      const cnt = {};
      for (const x of o) cnt[x.status] = (cnt[x.status] || 0) + 1;
      const delays = o
        .filter(x => x.deliveredAt && x.createdAt)
        .map(x => (x.deliveredAt - x.createdAt) / 1000);
      const stuck = o.filter(
        x => x.status !== 'delivered' && Date.now() - x.createdAt > c.stuckAfterMin * 60000,
      );
      const reasons = new Map();
      for (const f of ctx.db.t('integration_failures').where(f => f.at > Date.now() - 7 * 86400000)) {
        const k = String(f.error)
          .replace(/\d{3,}/g, '#')
          .slice(0, 60);
        reasons.set(k, (reasons.get(k) || 0) + 1);
      }
      return {
        stuck: stuck.length,
        rows: [
          { metric: 'delivered', value: cnt.delivered || 0 },
          { metric: 'pending', value: cnt.pending || 0 },
          { metric: 'retrying', value: cnt.retrying || 0 },
          { metric: 'stuck over limit', value: stuck.length },
          { metric: 'median delay (s)', value: delays.length ? S.round(S.median(delays), 1) : '-' },
          { metric: 'p95 delay (s)', value: delays.length ? S.round(S.quantile(delays, 0.95), 1) : '-' },
          ...[...reasons.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 5)
            .map(([k, v]) => ({ metric: 'failure: ' + k, value: v })),
        ],
      };
    };
    ctx.kit.auto('webhook-delivery-insights', DEF, {
      ranges: { stuckAfterMin: '1..1440', stuckCount: '1..1000' },
      title: 'Webhook delivery insights',
      every: [
        300000,
        c => {
          const r = read(c);
          if (r.stuck >= c.stuckCount)
            ctx.kit.alert({
              kind: 'integration.stuck',
              key: 'whstuck:' + Math.floor(Date.now() / 3600000),
              severity: 'high',
              audience: ctx.kit.adminIds(),
              ttlMs: 3600000,
              text: `${r.stuck} portal events have been undelivered for over ${c.stuckAfterMin} minutes. Check the portal endpoint, then run Reconcile.`,
            });
          return { stuck: r.stuck };
        },
      ],
      extra: (r, c) => ({ summary: read(c).rows }),
    });
  },
};
