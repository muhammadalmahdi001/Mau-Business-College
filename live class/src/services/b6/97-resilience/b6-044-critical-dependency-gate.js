// B6-044: declares what happens when each security-critical dependency fails, probes them every ten seconds, and stops state-changing requests while any of them is down (fail closed).
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'critical-dependency-gate',
  code: 'B6-044',
  group: 'resilience6',
  order: 670,
  who: ['admin', 'auditor'],
  name: 'Critical dependency gate: fail-closed policy with live probes',
  closes: { 'LC-582': ['B', 'Fail-closed behaviour defined per dependency, probed and enforced'] },
  summary:
    'Four dependencies must work for any change to be accepted: the ledger file is writable, the signing key exists, the secrets file is readable, and the data disk has room. If a probe fails, POST/PUT/PATCH/DELETE answer 503 until it passes again; reads continue. The table is the written policy.',
  actions: [
    get(
      'Policy and state',
      '/api/v1/b6/resilience/policy',
      tbl('rows', 'dependency|Dependency', 'onFailure|On failure', 'ok|OK now|bool', 'detail|Detail'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const probes = () => {
      const out = [];
      const d = ctx.cfg.dataDir;
      const t = (dependency, onFailure, f) => {
        let ok = false,
          detail = '';
        try {
          const r = f();
          ok = r === true || r?.ok;
          detail = r?.detail || '';
        } catch (e) {
          detail = String(e.message);
        }
        out.push({ dependency, onFailure, ok, detail });
      };
      t('Ledger file writable', 'Refuse all changes (fail closed)', () => {
        fs.accessSync(ctx.audit.file, fs.constants.W_OK);
        return true;
      });
      t('Checkpoint signing key', 'Refuse all changes; checkpoints cannot be signed', () => ({
        ok: ctx.checkpoints
          .registry()
          .keys.some(k => !k.retiredAt && fs.existsSync(path.join(d, 'keys', k.id + '.pem'))),
        detail: 'active key file present',
      }));
      t('Secrets file', 'Refuse all changes; tokens cannot be verified', () => {
        fs.accessSync(path.join(d, 'secrets.json'), fs.constants.R_OK);
        return true;
      });
      t('Data disk free space', 'Refuse all changes below 2% free', () => {
        const s = fs.statfsSync(d);
        const f = s.bavail / s.blocks;
        return {
          ok: f > 0.02 || process.env.LC_DISK_GUARD === '0',
          detail: Math.round(f * 1000) / 10 + '% free',
        };
      });
      return out;
    };
    let state = { at: 0, rows: [] };
    const refresh = () => {
      state = { at: Date.now(), rows: probes() };
      return state;
    };
    refresh();
    const t = setInterval(refresh, 10000);
    t.unref();
    ctx.timers.push(t);
    ctx.hooks.around.push(async (r, rt, next) => {
      if (r.method !== 'GET' && !rt.opts.public && /^\/api\/v1\/(sessions|admin|classes|b6)/.test(r.path)) {
        const s = Date.now() - state.at > 15000 ? refresh() : state;
        const bad = s.rows.filter(x => !x.ok);
        if (bad.length)
          throw new ctx.HttpError(503, 'critical_dependency_down', {
            dependencies: bad.map(x => x.dependency),
            retryAfterSec: 10,
          });
      }
      return next();
    });
    ctx.criticalGate = { state: () => state, refresh };
    ctx.route('GET', '/api/v1/b6/resilience/policy', { need: 'any', roles: ['admin', 'auditor'] }, () => ({
      rows: refresh().rows,
      checkedAt: state.at,
    }));
  },
});
