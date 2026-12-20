// B7-008: a handler that runs longer than its deadline is answered with 503 so one stuck request cannot hold a caller open indefinitely.
import { svc, kv, get, b7t } from '../../../lib/b7.js';
const EXEMPT = [
  /\/events$/,
  /\/chunks?(\/|$)/,
  /\/b7\/(drill|ui-contract)/,
  /\/export/,
  /\/backup/,
  /\/upload/,
  /\/recording/,
  /\/ws\b/,
];
export default svc({
  id: 'request-deadline-guard',
  code: 'B7-008',
  closes: { 'LC-551': ['P', 'Per-request time limit enforced for ordinary routes'] },
  group: 'ops7',
  order: 807,
  who: ['admin'],
  name: 'Request deadline guard: slow handlers answered 503 instead of hanging, streams and uploads exempt',
  summary:
    'Ordinary API routes get a deadline (default 20 s). When it passes, the caller receives 503 request_timeout with a Retry-After header and the event is counted. Event streams, uploads, recording chunks, exports, backups and the drills are exempt.',
  actions: [get('Timeout counters', '/api/v1/b7/ops/deadline', kv(), { auto: true })],
  init(ctx) {
    const cfg = ctx.kit.cfg('request-deadline-guard', { enabled: true, timeoutMs: 20000 });
    const stat = { timedOut: 0, last: [] };
    ctx.hooks.around.push(async (r, rt, next) => {
      const c = cfg.get();
      if (!c.enabled || rt.opts.stream || rt.opts.raw || EXEMPT.some(x => x.test(r.path))) return next();
      let timer;
      const to = new Promise((_, no) => {
        timer = setTimeout(
          () => no(new ctx.HttpError(503, 'request_timeout', { retryAfterSec: 5 })),
          c.timeoutMs,
        );
      });
      try {
        return await Promise.race([next(), to]);
      } catch (e) {
        if (e.message === 'request_timeout') {
          stat.timedOut++;
          stat.last.unshift({ at: Date.now(), route: rt.method + ' ' + rt.p });
          stat.last.length = Math.min(stat.last.length, 20);
          ctx.log.error('request_timeout', { route: rt.p, ms: c.timeoutMs });
        }
        throw e;
      } finally {
        clearTimeout(timer);
      }
    });
    ctx.route('GET', '/api/v1/b7/ops/deadline', { need: 'admin' }, () => ({
      config: cfg.get(),
      timedOut: stat.timedOut,
      last: stat.last,
    }));
    ctx.route('PUT', '/api/v1/b7/ops/deadline', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { enabled: 'bool?', timeoutMs: 'int:1000..120000?' });
      const v = cfg.set(b);
      ctx.log.audit(r, 'b7.deadline.changed', v);
      return { config: v };
    });
  },
});
