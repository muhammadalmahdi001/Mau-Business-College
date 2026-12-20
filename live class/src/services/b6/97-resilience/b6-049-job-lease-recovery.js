// B6-049: a background job stuck in “running” for longer than its lease (the worker died) is put back in the queue, and one that keeps dying is marked dead.
import { autoSvc } from '../../../lib/b6.js';
const seen = new Map();
export default autoSvc({
  id: 'job-lease-recovery',
  code: 'B6-049',
  group: 'resilience6',
  order: 675,
  name: 'Job lease recovery: stuck jobs requeued, repeatedly stuck jobs marked dead',
  closes: { 'LC-541': ['B', 'Durable queue recovers jobs whose worker died mid-run'] },
  summary:
    'Remembers when each job was first seen running. Past the lease it is requeued (attempt counted); at five attempts it is marked dead and appears in the failed-jobs list.',
  def: { leaseSec: 180 },
  labels: { leaseSec: 'Lease (seconds)' },
  ranges: { leaseSec: '10..86400' },
  everyMs: 30000,
  rows: 'rows',
  cols: [
    { key: 'name', label: 'Job' },
    { key: 'status', label: 'Status' },
    { key: 'attempts', label: 'Attempts' },
  ],
  run(ctx, c) {
    const J = ctx.db.t('jobs');
    let req = 0,
      dead = 0;
    const run = J.where(j => j.status === 'running');
    const ids = new Set(run.map(j => j.id));
    for (const k of seen.keys()) if (!ids.has(k)) seen.delete(k);
    for (const j of run) {
      const t = seen.get(j.id) || Date.now();
      seen.set(j.id, t);
      if (Date.now() - t > c.leaseSec * 1000) {
        seen.delete(j.id);
        const a = (j.attempts || 0) + 1;
        if (a >= 5) {
          J.update(j.id, { status: 'dead', attempts: a, error: 'lease_expired' });
          dead++;
        } else {
          J.update(j.id, { status: 'queued', attempts: a, runAt: Date.now() });
          req++;
        }
      }
    }
    if (req || dead) ctx.kit.audit('b6.jobs.lease_recovered', { requeued: req, dead });
    return { requeued: req, dead };
  },
  extra: ctx => ({
    rows: ctx.db
      .t('jobs')
      .where(j => ['running', 'dead'].includes(j.status))
      .slice(-50)
      .map(j => ({ name: j.name, status: j.status, attempts: j.attempts })),
  }),
});
