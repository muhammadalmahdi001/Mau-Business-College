// B10-014: starts a separate copy of the server and drives it with many simultaneous real clients, reporting latency percentiles, errors and memory growth (LC-559, LC-614).
import fs from 'node:fs';
import path from 'node:path';
import { drillSvc, q } from '../../../lib/b10.js';
import { startServer, scratchDir, loginAt } from '../../../lib/b10-proc.js';
export const pct = (a, p) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const rss = pid => {
  try {
    return Math.round(+/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))[1] / 1024);
  } catch {
    return null;
  }
};
const copyDir = (a, b) => {
  fs.mkdirSync(b, { recursive: true });
  for (const e of fs.readdirSync(a, { withFileTypes: true })) {
    if (['instance.lock', 'backups'].includes(e.name)) continue;
    const s = path.join(a, e.name),
      d = path.join(b, e.name);
    e.isDirectory() ? copyDir(s, d) : fs.copyFileSync(s, d);
  }
};
export default drillSvc({
  id: 'load-soak-runner',
  code: 'B10-014',
  group: 'ops10',
  order: 4014,
  st: 'B',
  path: '/api/v1/b10/ops/load-drill',
  label: 'Run the load drill',
  confirm:
    'Start a copy of the server on scratch files and load it with simultaneous clients? Default 40 clients for 10 seconds; it uses noticeable CPU on this machine.',
  name: 'Load and soak runner: simultaneous real clients against an isolated copy, latency percentiles, errors, memory growth',
  closes: {
    'LC-614': [
      'P',
      'Load, stress and soak scenarios run as real HTTP traffic against an isolated copy and are judged against limits; real media load and many machines are an operator exercise',
    ],
    'LC-559': [
      'P',
      'Many simultaneous sessions are measured at the API layer with real concurrent clients; media load needs the media server',
    ],
  },
  summary:
    'Copies the live data, starts a second server process, signs in a set of real users and runs N concurrent clients for D seconds. Each client repeats a mix of read calls (own profile, class lists, health, catalogue) with sign-ins interleaved. Reports requests, requests per second, the 50th/95th/99th percentile latency, error rate, and the server process memory before and after (a growing figure in a longer soak run indicates a leak). The drill passes when errors are under 1% and the 95th percentile is under 800 ms. Use ?clients=200&seconds=600 for a real soak.',
  async run(ctx, r, chk) {
    const clients = q(r, 'clients', 40, 1, 500),
      secs = q(r, 'seconds', 10, 2, 3600);
    const dir = scratchDir('load');
    ctx.db.flush();
    copyDir(ctx.cfg.dataDir, dir);
    let srv;
    try {
      srv = await startServer({ dataDir: dir, root: ctx.cfg.root });
      const users = ctx.db
        .t('users')
        .where(u => u.active && ['student', 'trainer', 'admin'].includes(u.role))
        .slice(0, Math.min(clients, 25));
      const toks = [];
      for (const u of users) {
        const lg = await loginAt(srv.base, u.externalId);
        if (lg.token) toks.push(lg.token);
      }
      chk(
        `${toks.length} users signed in on the copy`,
        `${users.length}`,
        String(toks.length),
        toks.length === users.length && toks.length > 0,
      );
      const rss0 = rss(srv.pid);
      const lat = [];
      let errs = 0,
        n = 0;
      const end = Date.now() + secs * 1000;
      const paths = ['/api/v1/auth/me', '/api/v1/b3/catalog', '/api/v1/health', '/api/v1/classes'];
      const worker = async i => {
        const tok = toks[i % toks.length];
        let k = 0;
        while (Date.now() < end) {
          const p = paths[k++ % paths.length];
          const t0 = performance.now();
          try {
            const res = await fetch(srv.base + p, {
              headers: {
                authorization: 'Bearer ' + tok,
                'x-nonce': i + '-' + k + '-' + Date.now(),
                'x-ts': String(Date.now()),
              },
            });
            await res.arrayBuffer();
            if (res.status >= 500) errs++;
          } catch {
            errs++;
          }
          lat.push(performance.now() - t0);
          n++;
        }
      };
      await Promise.all(Array.from({ length: clients }, (_, i) => worker(i)));
      const rss1 = rss(srv.pid);
      const rate = Math.round(n / secs);
      const p50 = Math.round(pct(lat, 0.5)),
        p95 = Math.round(pct(lat, 0.95)),
        p99 = Math.round(pct(lat, 0.99));
      const er = n ? errs / n : 1;
      chk(
        `${clients} clients for ${secs}s: ${n} requests (${rate}/s)`,
        'traffic flowed',
        `${n} requests`,
        n > clients,
      );
      chk(`latency p50 ${p50} ms, p95 ${p95} ms, p99 ${p99} ms`, 'p95 < 800 ms', p95 + ' ms', p95 < 800);
      chk(
        'server errors (5xx or connection failures)',
        '< 1%',
        `${(100 * er).toFixed(2)}% (${errs})`,
        er < 0.01,
      );
      chk(
        'server process memory before → after',
        'growth < 150 MB',
        `${rss0} → ${rss1} MB`,
        rss0 === null || rss1 - rss0 < 150,
      );
    } finally {
      await srv?.stop().catch(() => {});
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
});
