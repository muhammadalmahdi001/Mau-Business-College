// B5-094: circuit-breaker state machine fed by portal-down events: closed → open after N failures in a window → half-open after a cool-down, with the history exposed.
import { svc, get, kv } from '../../../lib/b5.js';
export default svc({
  id: 'portal-circuit-monitor',
  code: 'B5-094',
  group: 'platform3',
  order: 460,
  st: 'P',
  who: ['admin'],
  name: 'Portal circuit monitor: closed / open / half-open state from failure events',
  limit:
    'It tracks and reports the breaker state from portal-down events and the failure table; it does not itself short-circuit portal calls (that needs a wrapper around every adapter call, which was not done). History is in memory and resets on restart.',
  summary:
    'Counts portal-down events in a sliding window (default 3 in 5 minutes opens the circuit); after the cool-down (default 2 minutes) the state is half-open until a quiet window passes. Also shows the last recorded integration failures from the store. Raises one alert when the circuit opens.',
  actions: [get('State', '/api/v1/b5/platform/portal-circuit', kv(), { auto: true })],
  init(ctx) {
    const ev = [];
    const CFG = { n: 3, windowMs: 300000, coolMs: 120000 };
    let openedAt = null;
    ctx.bus.on('integration.portal_down', () => {
      ev.push(Date.now());
      while (ev.length > 200) ev.shift();
      const recent = ev.filter(t => Date.now() - t <= CFG.windowMs).length;
      if (recent >= CFG.n && !openedAt) {
        openedAt = Date.now();
        ctx.kit.alert({
          kind: 'portal.circuit_open',
          severity: 'critical',
          key: 'b5circuit',
          ttlMs: 600000,
          text: `Portal circuit opened: ${recent} failures in ${CFG.windowMs / 60000} minutes.`,
        });
      }
    });
    const state = () => {
      const now = Date.now();
      const recent = ev.filter(t => now - t <= CFG.windowMs).length;
      if (openedAt && recent >= CFG.n) return 'open';
      if (openedAt && now - (ev.at(-1) || openedAt) < CFG.coolMs) return 'half-open';
      if (openedAt && recent < CFG.n) openedAt = null;
      return 'closed';
    };
    ctx.route('GET', '/api/v1/b5/platform/portal-circuit', { need: 'admin' }, r => {
      const s = state();
      return {
        state: s,
        failuresInWindow: ev.filter(t => Date.now() - t <= CFG.windowMs).length,
        threshold: CFG.n,
        windowMin: CFG.windowMs / 60000,
        openedAt,
        lastFailureAt: ev.at(-1) || null,
        storedFailures: ctx.db.t('integration_failures').count(),
        latestStored: ctx.db
          .t('integration_failures')
          .all()
          .sort((a, b) => b.at - a.at)
          .slice(0, 5)
          .map(x => ({ type: x.type, error: x.error, at: x.at })),
      };
    });
  },
});
