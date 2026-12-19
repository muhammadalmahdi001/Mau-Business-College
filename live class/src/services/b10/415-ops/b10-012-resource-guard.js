// B10-012: watches memory, CPU and event-loop delay (container limits aware) and sheds heavy work with a 503 before the process falls over (LC-551).
import fs from 'node:fs';
import os from 'node:os';
import { multi, sget, act } from '../../../lib/b10.js';
const num = f => {
  try {
    const t = fs.readFileSync(f, 'utf8').trim();
    return t === 'max' ? null : +t;
  } catch {
    return null;
  }
};
export const memory = () => {
  const cur = num('/sys/fs/cgroup/memory.current') ?? num('/sys/fs/cgroup/memory/memory.usage_in_bytes');
  let max = num('/sys/fs/cgroup/memory.max') ?? num('/sys/fs/cgroup/memory/memory.limit_in_bytes');
  if (!max || max > os.totalmem() * 2) max = os.totalmem();
  const used = cur ?? os.totalmem() - os.freemem();
  return {
    usedMb: Math.round(used / 1048576),
    limitMb: Math.round(max / 1048576),
    pct: Math.round((1000 * used) / max) / 10,
    source: cur !== null ? 'cgroup' : 'host',
  };
};
export const heavy = (method, p) =>
  (method === 'GET' && /\.(csv|xlsx|pdf)(\?|$)/.test(p)) ||
  (method === 'POST' && /\/(materials|recordings\/[^/]+\/chunks|b[0-9]+\/.*export)/.test(p)) ||
  (/\/(report|export)s?\//.test(p) && method === 'GET');
export const decide = ({ memPct, lagMs, memHigh = 90, lagHigh = 400 }) =>
  memPct >= memHigh
    ? { shed: true, why: `memory at ${memPct}%` }
    : lagMs >= lagHigh
      ? { shed: true, why: `event loop delayed ${lagMs} ms` }
      : { shed: false, why: 'ok' };
export default multi({
  id: 'resource-guard',
  code: 'B10-012',
  group: 'ops10',
  order: 4012,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-551': [
      'B',
      'Memory (container limit aware) and event-loop delay are measured; above 90% memory or 400 ms delay, downloads, exports and uploads get 503 with Retry-After while sign-in, joining and the ledger keep working',
    ],
  },
  name: 'Resource guard: memory, CPU and event-loop limits that shed heavy work before overload',
  summary:
    'Measures process and container memory against the container limit (cgroup) or host memory, CPU time used per second, and how late the event loop runs its timer. When memory is above 90% or the loop is more than 400 ms late, requests for downloads, exports and uploads are answered 503 “server_busy” with a Retry-After header, so classes in progress, sign-in and the ledger are not starved. Thresholds can be changed; an admin can simulate pressure to see the effect.',
  actions: [
    sget(
      'Status',
      '/api/v1/b10/ops/resources',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
    act(
      'sim',
      'Simulate pressure',
      'POST',
      '/api/v1/b10/ops/resources/simulate',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        fields: [
          { name: 'memPct', label: 'Pretend memory use %', type: 'number', optional: true },
          { name: 'minutes', label: 'For minutes', type: 'number', default: 1, optional: true },
        ],
      },
    ),
  ],
  routes(ctx) {
    let lag = 0,
      last = Date.now(),
      cpuPrev = process.cpuUsage(),
      cpuAt = Date.now(),
      cpuPct = 0;
    let sim = null;
    const st = { shed: 0, lastShedAt: null };
    const t = setInterval(() => {
      const n = Date.now();
      lag = Math.max(0, n - last - 200);
      last = n;
      if (n - cpuAt >= 5000) {
        const u = process.cpuUsage(cpuPrev);
        cpuPct = Math.round((1000 * (u.user + u.system)) / 1000 / (n - cpuAt)) / 10;
        cpuPrev = process.cpuUsage();
        cpuAt = n;
      }
    }, 200);
    t.unref();
    ctx.timers.push(t);
    const now = () => {
      const m = memory();
      const memPct = sim && sim.until > Date.now() ? sim.memPct : m.pct;
      const d = decide({
        memPct,
        lagMs: lag,
        memHigh: +process.env.LC_MEM_HIGH || 90,
        lagHigh: +process.env.LC_LAG_HIGH || 400,
      });
      return {
        ...m,
        pct: memPct,
        lagMs: lag,
        cpuPct,
        rssMb: Math.round(process.memoryUsage().rss / 1048576),
        simulated: !!(sim && sim.until > Date.now()),
        ...d,
        shedCount: st.shed,
        lastShedAt: st.lastShedAt,
      };
    };
    ctx.hooks.around.push(async (r, rt, next) => {
      if (heavy(r.method, r.path || rt.p)) {
        const s = now();
        if (s.shed) {
          st.shed++;
          st.lastShedAt = new Date().toISOString();
          throw new ctx.HttpError(503, 'server_busy', { why: s.why, retryAfterSec: 30 });
        }
      }
      return next();
    });
    ctx.route('GET', '/api/v1/b10/ops/resources', { need: 'admin' }, () => ({ result: now() }));
    ctx.route('POST', '/api/v1/b10/ops/resources/simulate', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { memPct: 'num:0..100?', minutes: 'num:0..30?' });
      sim =
        b.memPct === undefined || (b.minutes ?? 1) === 0
          ? null
          : { memPct: b.memPct, until: Date.now() + (b.minutes ?? 1) * 60000 };
      ctx.log.audit(r, 'b10.resource_simulated', { memPct: b.memPct ?? null });
      return { result: now() };
    });
    ctx.b10 = Object.assign(ctx.b10 || {}, { resources: now });
  },
});
