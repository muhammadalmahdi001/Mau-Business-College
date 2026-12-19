// B6-014: autonomous: connection-quality samples and media events older than the telemetry window are deleted (data minimisation); aggregated reports already stored are untouched.
import { autoSvc } from '../../../lib/b6.js';
export default autoSvc({
  id: 'telemetry-retention',
  code: 'B6-014',
  group: 'storage6',
  order: 613,
  name: 'Telemetry retention: quality samples and media events deleted after their window',
  closes: {
    'LC-395': ['P', 'Telemetry minimised on a schedule; a full PII review of logs is still a human task'],
  },
  st: 'P',
  limit:
    'Removes old telemetry rows only. Whether any other log or table holds personal data that should not be there needs a person to review (B6-043 helps find candidates).',
  summary:
    'Uses the “telemetry” window of B6-011. Deletes in bounded batches and never touches a class under legal hold.',
  def: { batch: 2000 },
  labels: { batch: 'Max rows per run' },
  ranges: { batch: '1..50000' },
  everyMs: 6 * 3600000,
  rows: 'rows',
  cols: [
    { key: 'label', label: 'Measure' },
    { key: 'n', label: 'Count' },
  ],
  run(ctx, c) {
    const k = ctx.retentionKinds;
    if (!k) return { skipped: 'no_policy' };
    const w = k.windows().telemetry;
    let n = 0;
    for (const tn of ['quality', 'media_events'])
      for (const x of ctx.db.t(tn).all()) {
        if (n >= c.batch) break;
        if (!x.ts || Date.now() - x.ts < w * 864e5 || (x.sessionId && k.held(x.sessionId))) continue;
        ctx.db.t(tn).remove(x.id);
        n++;
      }
    if (n) ctx.kit.audit('b6.telemetry.deleted', { n, windowDays: w });
    return { deleted: n };
  },
  extra: ctx => ({
    rows: [
      { label: 'Quality samples', n: ctx.db.t('quality').count() },
      { label: 'Media events', n: ctx.db.t('media_events').count() },
    ],
  }),
});
