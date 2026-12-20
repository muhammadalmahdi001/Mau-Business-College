// B6-047: if a critical dependency stays down for several minutes, live classes are wound up in order: staff warned, recordings finalised, classes ended with a clear reason.
import { autoSvc } from '../../../lib/b6.js';
export default autoSvc({
  id: 'graceful-termination',
  code: 'B6-047',
  group: 'resilience6',
  order: 673,
  name: 'Graceful termination: live classes wound up when a critical dependency cannot recover',
  closes: {
    'LC-588': [
      'B',
      'Staged warning then orderly end of live classes through the session state machine; tested with a forced dependency failure',
    ],
  },
  summary:
    'Watches B6-044. After “warnAfterMin” minutes of an unresolved failure every live class’s staff get a warning; after “endAfterMin” minutes each live class is ended with the reason “service dependency failure” and every member is notified. A recovery before then cancels the sequence.',
  def: { warnAfterMin: 3, endAfterMin: 10 },
  labels: { warnAfterMin: 'Warn staff after (minutes)', endAfterMin: 'End classes after (minutes)' },
  ranges: { warnAfterMin: '1..60', endAfterMin: '2..120' },
  everyMs: 30000,
  rows: 'rows',
  cols: [
    { key: 'label', label: 'Measure' },
    { key: 'value', label: 'Value' },
  ],
  init(ctx) {
    ctx.b6down = { since: null, warned: false };
  },
  run(ctx, c) {
    const g = ctx.criticalGate;
    if (!g) return { skipped: 'no_gate' };
    const bad = g.state().rows.filter(x => !x.ok);
    const d = ctx.b6down;
    if (!bad.length) {
      d.since = null;
      d.warned = false;
      return { healthy: true };
    }
    d.since ??= Date.now();
    const min = (Date.now() - d.since) / 60000;
    const live = ctx.db.t('sessions').where(s => s.status === 'live');
    if (min >= c.warnAfterMin && !d.warned) {
      d.warned = true;
      for (const s of live)
        ctx.kit.alert({
          kind: 'platform.critical_down',
          severity: 'critical',
          sessionId: s.id,
          text: `A critical service (${bad.map(x => x.dependency).join(', ')}) is down. This class will be ended in ${Math.round(c.endAfterMin - min)} minutes if it is not restored.`,
          key: 'b6:term:' + s.id,
          ttlMs: 600000,
        });
    }
    if (min >= c.endAfterMin) {
      let ended = 0;
      for (const s of live) {
        try {
          ctx.sm.transition(s, 'ended', { actor: 'system', reason: 'service_dependency_failure' });
          ended++;
        } catch (e) {
          ctx.log.error('terminate_failed', { sid: s.id, msg: e.message });
        }
      }
      if (ended) ctx.kit.audit('b6.sessions.terminated', { ended, dependencies: bad.map(x => x.dependency) });
      d.since = null;
      d.warned = false;
      return { ended };
    }
    return { waitingMin: Math.round(min * 10) / 10 };
  },
  extra: ctx => ({
    rows: [
      {
        label: 'Unhealthy since',
        value: ctx.b6down?.since ? new Date(ctx.b6down.since).toISOString() : 'healthy',
      },
      { label: 'Live classes', value: ctx.db.t('sessions').count(s => s.status === 'live') },
    ],
  }),
});
