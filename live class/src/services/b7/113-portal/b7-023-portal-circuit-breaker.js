// B7-023: every call to the portal adapter goes through a circuit breaker; after repeated failures calls stop for a cool-down and last known answers are served.
import { svc, get, act, kv, tbl, b7t } from '../../../lib/b7.js';
export default svc({
  id: 'portal-circuit-breaker',
  code: 'B7-023',
  group: 'portal7',
  order: 830,
  who: ['admin'],
  name: 'Portal circuit breaker: failing portal calls cut off, last known answers served, probing resumes by itself',
  summary:
    'Wraps each method of the portal adapter. Closed: calls pass and good read answers are remembered. After N consecutive failures the breaker opens for a cool-down: reads return the last known answer (marked stale) and login-type calls fail fast with 503. After the cool-down one trial call is let through (half-open); success closes it again.',
  actions: [
    get('Breaker state', '/api/v1/b7/portal/breaker', kv(), { auto: true }),
    act('reset', 'Close the breaker now', 'POST', '/api/v1/b7/portal/breaker/reset', kv(), {
      who: ['admin'],
      confirm: 'Force the breaker closed?',
    }),
  ],
  init(ctx) {
    /* B12: a read never asked before an outage gets the cautious answer (not enrolled, not confirmed, empty list) instead of a 503 that takes whole pages down */ const cfg =
      ctx.kit.cfg('portal-circuit-breaker', { failures: 5, coolDownSec: 30 });
    const st = {
      state: 'closed',
      fails: 0,
      openedAt: 0,
      calls: 0,
      shortCircuited: 0,
      stale: 0,
      lastError: null,
      trips: 0,
    };
    const cache = new Map();
    const WRITE = new Set(['authenticate']);
    const SAFE_DEFAULT = {
      isEnrolled: false,
      trainerAssigned: false,
      timetableConfirms: false,
      cohortsOf: [],
      cohortMembers: [],
      cohortIds: [],
    };
    const real = ctx.portal;
    const trip = e => {
      st.fails++;
      st.lastError = String(e?.message || e);
      if (st.state === 'half' || st.fails >= cfg.get().failures) {
        if (st.state !== 'open') {
          st.trips++;
          ctx.kit.alert({
            kind: 'portal.breaker_open',
            severity: 'critical',
            text:
              'Portal calls are failing; the breaker is open for ' +
              cfg.get().coolDownSec +
              ' s. Last known data is being served.',
            audience: 'admins',
            key: 'breaker',
            ttlMs: 600000,
          });
        }
        st.state = 'open';
        st.openedAt = Date.now();
      }
    };
    const ok = () => {
      st.fails = 0;
      if (st.state !== 'closed') st.state = 'closed';
    };
    const wrapped = {};
    for (const [k, fn] of Object.entries(real)) {
      if (typeof fn !== 'function') {
        wrapped[k] = fn;
        continue;
      }
      wrapped[k] = (...a) => {
        st.calls++;
        const key = k + JSON.stringify(a);
        if (st.state === 'open') {
          if (Date.now() - st.openedAt >= cfg.get().coolDownSec * 1000) st.state = 'half';
          else {
            st.shortCircuited++;
            if (!WRITE.has(k) && cache.has(key)) {
              st.stale++;
              return cache.get(key);
            }
            if (k in SAFE_DEFAULT) {
              st.defaulted = (st.defaulted || 0) + 1;
              return structuredClone(SAFE_DEFAULT[k]);
            }
            throw new ctx.HttpError(503, 'portal_unavailable', {
              retryAfterSec: Math.ceil((cfg.get().coolDownSec * 1000 - (Date.now() - st.openedAt)) / 1000),
            });
          }
        }
        let out;
        try {
          out = real[k](...a);
        } catch (e) {
          trip(e);
          throw e;
        }
        if (out && typeof out.then === 'function')
          return out.then(
            v => {
              ok();
              if (!WRITE.has(k)) cache.set(key, v);
              return v;
            },
            e => {
              trip(e);
              throw e;
            },
          );
        ok();
        if (!WRITE.has(k)) {
          cache.set(key, out);
          if (cache.size > 2000) cache.delete(cache.keys().next().value);
        }
        return out;
      };
    }
    ctx.portal = wrapped;
    ctx.b7 = ctx.b7 || {};
    ctx.b7.breaker = st;
    ctx.b7.breakerReal = real;
    ctx.route('GET', '/api/v1/b7/portal/breaker', { need: 'admin' }, () => ({
      config: cfg.get(),
      ...st,
      cached: cache.size,
    }));
    ctx.route('POST', '/api/v1/b7/portal/breaker/reset', { need: 'admin' }, r => {
      st.state = 'closed';
      st.fails = 0;
      ctx.log.audit(r, 'b7.breaker.reset', {});
      return { state: st.state };
    });
  },
});
