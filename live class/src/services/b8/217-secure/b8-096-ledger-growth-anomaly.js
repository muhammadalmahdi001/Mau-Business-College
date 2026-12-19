// B8-096: audit-ledger events per hour: the last full hour against the previous 24 hours.
import { watched } from '../../../lib/b8.js';
export default watched({
  id: 'ledger-growth-anomaly',
  code: 'B8-096',
  group: 'secure8',
  order: 1612,
  alert: 'secure.ledger_burst',
  path: '/api/v1/b8/secure/ledger-growth',
  who: ['admin'],
  need: { need: 'admin' },
  name: 'Ledger growth anomaly: an hour with far more events than usual',
  summary:
    'Counts ledger events per hour. The last complete hour is flagged when it holds at least 50 events and at least 5 times the median of the 24 hours before it (median of zero counts as 1). The event types that grew most are named. A sudden burst can be a runaway automation, an import or someone scripting the API.',
  cols: [
    { key: 'hour', label: 'Hour' },
    { key: 'events', label: 'Events' },
    { key: 'median', label: 'Median of prior 24 h' },
    { key: 'top', label: 'Biggest contributors' },
  ],
  run(ctx, r) {
    const H = 3600000,
      now = Number(r.query.asOf) || Date.now(),
      end = Math.floor(now / H) * H,
      start = end - H;
    const ev = ctx.audit.read().filter(e => e.ts >= end - 25 * H && e.ts < end);
    const per = Array(25).fill(0);
    for (const e of ev) per[Math.min(24, Math.floor((e.ts - (end - 25 * H)) / H))]++;
    const last = per[24],
      prior = per.slice(0, 24).sort((a, b) => a - b),
      med = (prior[11] + prior[12]) / 2 || 1;
    const flagged = last >= 50 && last >= 5 * med;
    const types = {};
    for (const e of ev.filter(e => e.ts >= start)) types[e.type] = (types[e.type] || 0) + 1;
    const top = Object.entries(types)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([k, v]) => `${k} ×${v}`)
      .join(', ');
    const rows = flagged
      ? [
          {
            hour: new Date(start + 3 * H).toISOString().slice(0, 13).replace('T', ' ') + ':00',
            events: last,
            median: med,
            top,
          },
        ]
      : [];
    return {
      rows,
      hourEvents: last,
      median: med,
      summary: flagged
        ? `Last hour had ${last} events (median ${med}).`
        : `Last hour ${last} events; normal (median ${med}).`,
    };
  },
});
