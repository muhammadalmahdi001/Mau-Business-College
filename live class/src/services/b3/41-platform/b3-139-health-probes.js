// B3-139: deep health checks for an orchestrator or an admin: event-loop lag, free disk, ledger and store writability, job backlog age, and a final ok/degraded/fail verdict per check.
import fs from 'node:fs';
import { monitorEventLoopDelay } from 'node:perf_hooks';
export default {
  id: 'health-probes',
  order: 200.5,
  group: 'platform',
  codes: {
    'B3-139': [
      'B',
      'Deep health probes: loop lag, disk, ledger/store writable, job backlog; liveness vs readiness verdicts',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Deep health',
    summary:
      'Checks: event-loop p99 delay (<100 ms ok, <500 degraded), free disk on the data volume (>10% ok, >3% degraded), ledger file writable, store readable, oldest queued job age (<2 min ok, <10 min degraded), dead jobs.',
    actions: [
      {
        id: 'run',
        label: 'Run checks',
        method: 'GET',
        path: '/api/v1/b3/health/deep',
        fields: [],
        auto: true,
        render: {
          type: 'table',
          rows: 'checks',
          cols: [
            { key: 'name', label: 'Check' },
            { key: 'status', label: 'Status' },
            { key: 'detail', label: 'Detail' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const h = monitorEventLoopDelay({ resolution: 20 });
    h.enable();
    const lvl = { ok: 0, degraded: 1, fail: 2 };
    const run = () => {
      const checks = [];
      const add = (name, status, detail) => checks.push({ name, status, detail });
      const p99 = h.percentile(99) / 1e6;
      add('event loop p99', p99 < 100 ? 'ok' : p99 < 500 ? 'degraded' : 'fail', `${p99.toFixed(1)} ms`);
      h.reset();
      try {
        const s = fs.statfsSync(ctx.cfg.dataDir);
        const free = s.bavail / s.blocks;
        add(
          'disk free',
          free > 0.1 ? 'ok' : free > 0.03 ? 'degraded' : 'fail',
          `${(free * 100).toFixed(1)}% (${Math.round((s.bavail * s.bsize) / 1048576)} MB)`,
        );
      } catch (e) {
        add('disk free', 'degraded', 'unavailable: ' + e.code);
      }
      try {
        fs.accessSync(ctx.audit.file, fs.constants.W_OK);
        add('ledger writable', 'ok', 'yes');
      } catch {
        add('ledger writable', 'fail', 'no');
      }
      try {
        ctx.db.t('kv').all();
        add('store readable', 'ok', 'yes');
      } catch {
        add('store readable', 'fail', 'no');
      }
      const q = ctx.db.t('jobs').where(j => j.status === 'queued' && j.runAt <= Date.now());
      const age = q.length ? (Date.now() - Math.min(...q.map(j => j.runAt))) / 1000 : 0;
      add(
        'job backlog age',
        age < 120 ? 'ok' : age < 600 ? 'degraded' : 'fail',
        `${q.length} due, oldest ${Math.round(age)} s`,
      );
      const dead = ctx.db.t('jobs').count(j => j.status === 'dead');
      add('dead jobs', dead === 0 ? 'ok' : dead < 10 ? 'degraded' : 'fail', String(dead));
      const worst = checks.reduce((a, c) => Math.max(a, lvl[c.status]), 0);
      return { verdict: ['ok', 'degraded', 'fail'][worst], checks };
    };
    ctx.b3.health = { run };
    ctx.route('GET', '/api/v1/b3/health/deep', { need: 'any', roles: ['admin'] }, () => run());
    ctx.route('GET', '/api/v1/healthz', { public: true }, () => {
      const v = run().verdict;
      if (v === 'fail') throw new ctx.HttpError(503, 'unhealthy');
      return { status: v };
    });
  },
};
