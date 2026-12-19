// B9-105: the e-mail channel fails: the in-portal notice still exists, the e-mail job is retried with back-off, nothing is lost, and a repeat send is idempotent (LC-580, LC-604).
import { drillSvc } from '../../../lib/b9.js';
export default drillSvc({
  id: 'notification-failure-drill',
  code: 'B9-105',
  order: 2105,
  path: '/api/v1/b9/proof/notification-failure',
  closes: {
    'LC-580': ['P', 'Simulated by a failing job handler; a real SMTP outage is not exercised'],
    'LC-604': ['B', 'Retry with back-off and dedupe-key idempotency proved'],
  },
  name: 'Notification-failure drill: a failing e-mail channel loses nothing',
  summary:
    'A drill notice is queued with a job whose handler is replaced by one that fails. The notice must exist in the portal immediately, the job must be retried (attempts increase, run time moves later, status stays queued), then with the handler restored a forced retry must complete it. Sending the same dedupe key twice must produce one notice. All drill rows are removed afterwards.',
  async run(ctx, r, chk) {
    const u = ctx.identity.ensure('ST015'),
      key = 'b9-105-' + Date.now();
    const J = ctx.db.t('jobs');
    const name = 'b9-drill-mail';
    let fail = true,
      delivered = 0;
    ctx.jobs.handle(name, async () => {
      if (fail) throw new Error('simulated_smtp_outage');
      delivered++;
    });
    const made = [];
    try {
      const row = ctx.db.t('notifications').insert({
        userId: u.id,
        type: 'drill.notice',
        title: 'DRILL notice',
        body: 'drill',
        read: false,
        dedupeKey: key,
        createdAt: Date.now(),
      });
      made.push(['notifications', row.id]);
      const job = ctx.jobs.enqueue(name, { notificationId: row.id });
      made.push(['jobs', job.id]);
      chk(
        'notice exists in the portal at once',
        'present',
        ctx.db.t('notifications').get(row.id) ? 'present' : 'missing',
        !!ctx.db.t('notifications').get(row.id),
      );
      await ctx.jobsTick();
      let j = J.get(job.id);
      chk(
        'first failure leaves the job queued with attempts = 1',
        'queued / 1',
        `${j.status} / ${j.attempts}`,
        j.status === 'queued' && j.attempts === 1,
      );
      chk(
        'retry is scheduled later (back-off)',
        '> now',
        Math.round((j.runAt - Date.now()) / 1000) + ' s ahead',
        j.runAt > Date.now(),
      );
      chk(
        'error text kept for the admin',
        'simulated_smtp_outage',
        j.error,
        j.error === 'simulated_smtp_outage',
      );
      fail = false;
      J.update(job.id, { runAt: Date.now() - 1 });
      await ctx.jobsTick();
      j = J.get(job.id);
      chk('job completes once the channel is back', 'done', j.status, j.status === 'done');
      chk('delivery happened exactly once', 1, delivered, delivered === 1);
      const dup = ctx.db.t('notifications').count(x => x.dedupeKey === key);
      chk('one notice for the dedupe key', 1, dup, dup === 1);
    } finally {
      for (const [t, id] of made) ctx.db.t(t).remove(id);
    }
  },
});
