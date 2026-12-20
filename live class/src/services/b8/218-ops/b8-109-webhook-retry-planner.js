// B8-109: which portal events are waiting or dead, when each will retry, and a staggered requeue for dead ones.
import { multi, sget, act, round } from '../../../lib/b8.js';
export const backoff = attempts => Math.min(3600, 30 * 2 ** Math.max(0, attempts)) * 1000;
export default multi({
  id: 'webhook-retry-planner',
  code: 'B8-109',
  group: 'ops8',
  order: 1711,
  who: ['admin'],
  name: 'Webhook retry planner: undelivered portal events, next attempts and a staggered requeue',
  summary:
    'Every portal event that is not delivered is shown with its attempts, the job state (queued, running, dead), when the next attempt is due and the standard back-off (30 s doubling, capped at 1 h). “Requeue dead” puts dead jobs back in the queue spaced 15 seconds apart so a recovered portal is not hit by all of them at once; it never touches delivered events and every call is ledgered.',
  actions: [
    sget(
      'Undelivered events',
      '/api/v1/b8/ops/webhook-plan',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'type', label: 'Event' },
          { key: 'status', label: 'Status' },
          { key: 'attempts', label: 'Attempts' },
          { key: 'job', label: 'Job' },
          { key: 'nextInSec', label: 'Next in (s)' },
          { key: 'backoffSec', label: 'Back-off (s)' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['admin'] },
    ),
    act(
      'requeue',
      'Requeue dead events',
      'POST',
      '/api/v1/b8/ops/webhook-plan/requeue',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [], confirm: 'Requeue all dead portal events, 15 s apart?' },
    ),
  ],
  routes(ctx) {
    const jobOf = o => ctx.db.t('jobs').find(j => j.name === 'portal_event' && j.payload?.id === o.id);
    ctx.route('GET', '/api/v1/b8/ops/webhook-plan', { need: 'admin' }, () => {
      const now = Date.now();
      const rows = ctx.db
        .t('portal_outbox')
        .where(o => o.status !== 'delivered')
        .map(o => {
          const j = jobOf(o);
          return {
            id: o.id,
            type: o.type,
            status: o.status,
            attempts: o.attempts || 0,
            job: j?.status || 'none',
            nextInSec: j && j.status === 'queued' ? Math.max(0, round((j.runAt - now) / 1000, 0)) : null,
            backoffSec: backoff(o.attempts || 0) / 1000,
          };
        });
      const total = rows.length,
        dead = rows.filter(x => x.job === 'dead').length;
      return {
        rows: rows.slice(-300),
        total,
        dead,
        summary: `${total} undelivered, ${dead} dead.${total > 300 ? ' Showing the newest 300.' : ''}`,
      };
    });
    ctx.route('POST', '/api/v1/b8/ops/webhook-plan/requeue', { need: 'admin' }, r => {
      let n = 0;
      const now = Date.now();
      for (const o of ctx.db.t('portal_outbox').where(o => o.status !== 'delivered')) {
        const j = jobOf(o);
        if (j?.status === 'dead') {
          ctx.db.t('jobs').update(j.id, { status: 'queued', attempts: 0, runAt: now + n * 15000 });
          n++;
        }
      }
      ctx.log.audit(r, 'b8.webhooks_requeued', { requeued: n });
      return { result: { requeued: n, spacingSec: 15 } };
    });
  },
});
