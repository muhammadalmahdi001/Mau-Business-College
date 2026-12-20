// B6-075: autonomous: portal events waiting longer than their deadline, or failing repeatedly, are counted by age and raise an alert; the oldest are listed.
import { autoSvc } from '../../../lib/b6.js';
const rows = (ctx, c) =>
  ctx.db
    .t('portal_outbox')
    .where(o => o.status !== 'delivered')
    .map(o => ({
      id: o.id,
      type: o.type,
      status: o.status,
      attempts: o.attempts || 0,
      ageMin: Math.round((Date.now() - (o.createdAt || Date.now())) / 60000),
      late: (Date.now() - (o.createdAt || Date.now())) / 60000 > c.maxAgeMin,
    }))
    .sort((a, b) => b.ageMin - a.ageMin);
export default autoSvc({
  id: 'portal-outbox-sla',
  code: 'B6-075',
  group: 'portal6',
  order: 723,
  name: 'Portal outbox SLA: undelivered events by age with an alert on breach',
  closes: {
    'LC-516': [
      'P',
      'Delivery lag to the portal measured and alerted; the portal’s own acknowledgement format is not known',
    ],
  },
  st: 'P',
  limit:
    'Measures how long events wait in this system’s outbox. Whether the portal processed them depends on the portal’s acknowledgements, which are not defined yet.',
  summary:
    'Events not delivered within the limit (default 30 minutes) count as late. More than the allowed number of late events alerts the administrators once an hour.',
  def: { maxAgeMin: 30, maxLate: 3 },
  labels: { maxAgeMin: 'Late after (minutes)', maxLate: 'Alert above this many late events' },
  ranges: { maxAgeMin: '1..10080', maxLate: '0..1000' },
  everyMs: 300000,
  rows: 'rows',
  cols: [
    { key: 'type', label: 'Event' },
    { key: 'status', label: 'Status' },
    { key: 'attempts', label: 'Attempts' },
    { key: 'ageMin', label: 'Age (min)' },
    { key: 'late', label: 'Late', fmt: 'bool' },
  ],
  run(ctx, c) {
    const l = rows(ctx, c).filter(x => x.late);
    if (l.length > c.maxLate)
      ctx.kit.alert({
        kind: 'portal.outbox_late',
        severity: 'warning',
        text: `${l.length} portal events are older than ${c.maxAgeMin} minutes (oldest ${l[0].ageMin} min).`,
        audience: 'admins',
        key: 'b6:outbox',
        ttlMs: 3600000,
      });
    return { late: l.length };
  },
  extra: (ctx, c) => ({ rows: rows(ctx, c).slice(0, 50) }),
});
