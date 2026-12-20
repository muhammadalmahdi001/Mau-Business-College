// B6-043: caps the number of requests one address can have in flight and the number of live event streams one person can hold open; both limits are configurable.
import { svc, get, kv, F } from '../../../lib/b6.js';
const DEF = { maxInFlightPerIp: 80, maxStreamsPerUser: 6 };
export default svc({
  id: 'request-resource-limits',
  code: 'B6-043',
  group: 'security6',
  order: 662,
  who: ['admin'],
  name: 'Request resource limits: in-flight and open-stream caps per address and per person',
  closes: {
    'LC-551': [
      'P',
      'In-flight and stream caps are configurable; CPU and memory limits belong to the host or container',
    ],
  },
  st: 'P',
  limit:
    'Limits requests and streams only. CPU, memory and file-descriptor limits must be set on the host or in Docker (see docker-compose.yml).',
  summary:
    'Counts requests being handled per client address and open event streams per person. Above the limit the server answers 429 with a retry hint. Streams are counted when opened and released when the connection ends.',
  actions: [
    get('Current load', '/api/v1/b6/limits', kv(), { auto: true }),
    {
      id: 'set',
      label: 'Change limits',
      who: ['admin'],
      method: 'PUT',
      path: '/api/v1/b6/limits',
      fields: [
        F.num('maxInFlightPerIp', 'In-flight requests per address', 80),
        F.num('maxStreamsPerUser', 'Open streams per person', 6),
      ],
      render: { type: 'kv', path: 'limits' },
    },
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('resource-limits', DEF);
    const ip = new Map(),
      streams = new Map();
    let rejected = 0;
    ctx.hooks.around.push(async (r, rt, next) => {
      const c = cfg.get();
      const k = r.ip || 'x';
      const n = ip.get(k) || 0;
      if (!rt.opts.stream && n >= c.maxInFlightPerIp) {
        rejected++;
        throw new ctx.HttpError(429, 'too_many_requests_in_flight', { retryAfterSec: 1 });
      }
      if (rt.opts.stream && r.user) {
        const s = streams.get(r.user.id) || 0;
        if (s >= c.maxStreamsPerUser) {
          rejected++;
          throw new ctx.HttpError(429, 'too_many_open_streams', { limit: c.maxStreamsPerUser });
        }
        streams.set(r.user.id, s + 1);
        r.res.once('close', () => streams.set(r.user.id, Math.max(0, (streams.get(r.user.id) || 1) - 1)));
        return next();
      }
      ip.set(k, n + 1);
      try {
        return await next();
      } finally {
        ip.set(k, Math.max(0, (ip.get(k) || 1) - 1));
      }
    });
    ctx.route('GET', '/api/v1/b6/limits', { need: 'admin' }, () => ({
      limits: cfg.get(),
      inFlightAddresses: [...ip.entries()].filter(x => x[1]).length,
      openStreams: [...streams.values()].reduce((a, b) => a + b, 0),
      rejectedSinceStart: rejected,
    }));
    ctx.route('PUT', '/api/v1/b6/limits', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { maxInFlightPerIp: 'int:5..5000?', maxStreamsPerUser: 'int:1..50?' });
      const before = cfg.get();
      const v = cfg.set(b);
      ctx.log.audit(r, 'b6.limits.changed', { before, after: v });
      return { limits: v };
    });
  },
});
