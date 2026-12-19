// B12-005 (part of LC-535): process roles. LC_ROLE=api turns off every in-process background timer; a separate process (tools/job-worker.js) drives the same automations through an authenticated internal API. Each separate process (job worker, static UI host, audit service) sends a heartbeat so the administrator can see which parts of the split are really running.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { multi, sget, act } from '../../../lib/b12.js';
export default multi({
  id: 'process-roles',
  code: 'B12-005',
  group: 'arch12',
  order: 6005,
  who: ['admin'],
  st: 'B',
  name: 'Process roles: API process, job worker, UI host, audit service',
  summary:
    'Starting the server with LC_ROLE=api removes its own background timers. tools/job-worker.js then runs every automation on schedule by calling the internal job API with a shared internal key (file data/internal.key or LC_INTERNAL_KEY). tools/static-host.js serves the web pages and forwards /api to the API process. This page lists each process that reported in the last two minutes.',
  actions: [
    sget(
      'Process map',
      '/api/v1/b12/arch/processes',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const kf = path.join(ctx.cfg.dataDir, 'internal.key');
    let key = process.env.LC_INTERNAL_KEY || (fs.existsSync(kf) ? fs.readFileSync(kf, 'utf8').trim() : null);
    if (!key) {
      key = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(kf, key, { mode: 0o600 });
    }
    const beats = new Map();
    const okKey = r => {
      const h = String(r.headers?.['x-internal-key'] || '');
      const a = Buffer.from(h),
        b = Buffer.from(key);
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b))
        throw new ctx.HttpError(401, 'internal_key_required');
    };
    ctx.role = process.env.LC_ROLE || 'all';
    let driverSeen = null;
    ctx.route('GET', '/api/v1/b12/internal/jobs', { public: true }, r => {
      okKey(r);
      driverSeen = Date.now();
      return {
        role: ctx.role,
        now: Date.now(),
        jobs: [...ctx.kit.automations.values()]
          .filter(a => a.everyMs > 0)
          .map(a => ({
            id: a.id,
            everyMs: a.everyMs,
            lastRunAt: a.lastRunAt,
            running: a.running,
            enabled: a.enabled,
            runs: a.runs,
            errors: a.errors,
          })),
      };
    });
    ctx.route('POST', '/api/v1/b12/internal/jobs/:id/run', { public: true }, async r => {
      okKey(r);
      const a = ctx.kit.automations.get(r.params.id);
      if (!a) throw new ctx.HttpError(404, 'unknown_job');
      driverSeen = Date.now();
      try {
        const res = await a.run(false);
        return { id: a.id, result: res ?? null, runs: a.runs };
      } catch (e) {
        return { id: a.id, error: String(e.message || e), runs: a.runs };
      }
    });
    ctx.route('POST', '/api/v1/b12/internal/heartbeat', { public: true }, r => {
      okKey(r);
      const b = ctx.validate(r.body, {
        name: 'str:1..60',
        pid: 'int:0..99999999?',
        startedAt: 'num:0..99999999999999?',
        info: 'str:0..300?',
      });
      beats.set(b.name, {
        name: b.name,
        pid: b.pid || null,
        startedAt: b.startedAt || null,
        info: b.info || '',
        at: Date.now(),
      });
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/b12/arch/processes', { need: 'admin' }, () => {
      const now = Date.now();
      const rows = [
        {
          name: 'api',
          pid: process.pid,
          role: ctx.role,
          startedAt: Date.now() - process.uptime() * 1000,
          state: 'up',
        },
        ...[...beats.values()].map(b => ({
          ...b,
          state: now - b.at < 120000 ? 'up' : 'silent',
          ageMs: now - b.at,
        })),
      ];
      const need = ['job-worker', 'static-host', 'audit-service'];
      const missing = need.filter(n => !rows.some(x => x.name === n && x.state === 'up'));
      return {
        result: {
          role: ctx.role,
          inProcessTimers: ctx.role !== 'api',
          jobDriverLastSeenMs: driverSeen ? now - driverSeen : null,
          processes: rows,
          missing,
          split: ctx.role === 'api' && missing.length === 0,
        },
      };
    });
  },
});
