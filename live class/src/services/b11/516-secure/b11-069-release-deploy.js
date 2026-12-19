// B11-069: release deployment with automatic rollback: a new release directory, a health check, and the previous release restored if the new one is unhealthy (LC-016).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { multi, sget, act, sha256 } from '../../../lib/b11.js';
export function hashTree(dir) {
  const h = [];
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) {
        if (e.name === 'node_modules' || e.name === 'data') continue;
        walk(p);
      } else h.push(path.relative(dir, p) + ':' + sha256(fs.readFileSync(p)));
    }
  };
  walk(dir);
  return sha256(h.join('\n'));
}
export async function deploy({
  root,
  stagedDir,
  id,
  restart,
  health,
  wait = async () => {},
  tries = 10,
  intervalMs = 1000,
}) {
  const rel = path.join(root, 'releases'),
    cur = path.join(root, 'current');
  fs.mkdirSync(rel, { recursive: true });
  const target = path.join(rel, id);
  if (fs.existsSync(target)) throw new Error('release_exists');
  fs.cpSync(stagedDir, target, { recursive: true });
  const hash = hashTree(target);
  let previous = null;
  try {
    previous = fs.readlinkSync(cur);
  } catch {}
  const swap = to => {
    const tmp = cur + '.new';
    try {
      fs.unlinkSync(tmp);
    } catch {}
    fs.symlinkSync(to, tmp);
    fs.renameSync(tmp, cur);
  };
  swap(target);
  const r1 = await restart();
  if (!r1.ok) {
    if (previous) swap(previous);
    await restart();
    return { ok: false, rolledBack: !!previous, id, hash, reason: 'restart_failed' };
  }
  let healthy = false;
  for (let i = 0; i < tries && !healthy; i++) {
    await wait(intervalMs);
    healthy = await health();
  }
  if (!healthy) {
    if (previous) {
      swap(previous);
      await restart();
    }
    return { ok: false, rolledBack: !!previous, id, hash, reason: 'unhealthy_after_start' };
  }
  return { ok: true, id, hash, previous: previous ? path.basename(previous) : null };
}
export default multi({
  id: 'release-deploy',
  code: 'B11-069',
  group: 'secure11',
  order: 4169,
  who: ['admin'],
  st: 'K',
  limit:
    'NEEDS THE PRODUCTION HOST: set LC_DEPLOY_ROOT, LC_DEPLOY_STAGING and LC_RESTART_CMD (for example “systemctl restart measur”); deploy a good release, then one that fails to start, and confirm the previous release comes back by itself. The logic is tested with a stand-in restart and health check.',
  closes: {
    'LC-016': [
      'K',
      'Deployment creates a release directory, switches the current link atomically, restarts, checks health and rolls back to the previous release automatically; tested with stand-ins, not on a production host',
    ],
  },
  name: 'Release deployment with health check and automatic rollback',
  summary:
    'Copies a staged build into releases/<id>, records its content hash, switches the “current” link in one step, restarts the service with the configured command and waits for the health endpoint. If the restart fails or health never comes, the previous release is put back and restarted. The command comes from the server’s settings, never from the request.',
  actions: [
    sget(
      'Releases',
      '/api/v1/b11/deploy/releases',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
    act(
      'go',
      'Deploy a staged build',
      'POST',
      '/api/v1/b11/deploy',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        confirm: 'Deploy this release and restart the system?',
        fields: [
          { name: 'id', label: 'Release id' },
          { name: 'staged', label: 'Folder name under the staging area' },
        ],
      },
    ),
  ],
  routes(ctx) {
    const root = () => process.env.LC_DEPLOY_ROOT,
      staging = () => process.env.LC_DEPLOY_STAGING;
    ctx.route('GET', '/api/v1/b11/deploy/releases', { need: 'admin' }, () => {
      const rr = root();
      if (!rr) return { result: { configured: false } };
      const rel = path.join(rr, 'releases');
      let cur = null;
      try {
        cur = path.basename(fs.readlinkSync(path.join(rr, 'current')));
      } catch {}
      return {
        result: {
          configured: true,
          current: cur,
          releases: fs.existsSync(rel) ? fs.readdirSync(rel).sort() : [],
        },
      };
    });
    ctx.route('POST', '/api/v1/b11/deploy', { need: 'admin' }, async r => {
      const b = ctx.validate(r.body, { id: 'str:3..40', staged: 'str:1..80' });
      if (!/^[A-Za-z0-9._-]+$/.test(b.id) || !/^[A-Za-z0-9._-]+$/.test(b.staged))
        throw new ctx.HttpError(400, 'bad_name');
      if (!root() || !staging() || !process.env.LC_RESTART_CMD)
        throw new ctx.HttpError(501, 'deploy_not_configured');
      const src = path.join(staging(), b.staged);
      if (!fs.existsSync(src)) throw new ctx.HttpError(404, 'staged_build_not_found');
      ctx.log.audit(r, 'deploy.start', { id: b.id });
      const [cmd, ...args] = process.env.LC_RESTART_CMD.split(' ');
      const out = await deploy({
        root: root(),
        stagedDir: src,
        id: b.id,
        restart: async () => {
          const p = spawnSync(cmd, args, { timeout: 60000 });
          return { ok: p.status === 0 };
        },
        health: async () => {
          try {
            return (
              await fetch(process.env.LC_HEALTH_URL || `http://127.0.0.1:${ctx.port}/api/v1/health`, {
                signal: AbortSignal.timeout(3000),
              })
            ).ok;
          } catch {
            return false;
          }
        },
        wait: ms => new Promise(x => setTimeout(x, ms)),
      });
      ctx.log.audit(r, out.ok ? 'deploy.ok' : 'deploy.rolled_back', out);
      if (!out.ok)
        ctx.kit.alert({
          kind: 'deploy.failed',
          key: 'deploy:' + b.id,
          severity: 'critical',
          text: 'Release ' + b.id + ' failed (' + out.reason + '); rolled back: ' + out.rolledBack,
          ttlMs: 86400000,
        });
      return { result: out };
    });
  },
});
