#!/usr/bin/env node
// MAU Virtual Labs backend supervisor (Render). PID 1 of the container (started by entrypoint.sh as root).
//   * the platform core (VBL + VTL + gateway, via launcher/platform.mjs) runs as user "mau" with the secrets
//   * the Technology Lab workbench services run as SEPARATE users with a clean environment (no platform secrets):
//       netlab   NETLAB network simulator       (user lab,  127.0.0.1:4400)
//       ailab    AILAB machine-learning lab     (user lab,  127.0.0.1:4300)
//       terminal Terminal / code workspaces     (user term, 127.0.0.1:4200)
//     VTL core already proxies /api/v1/{netlab,ailab,terminal}/*, the lab UIs and their WebSockets to those ports.
//   A learner who escapes an AILAB notebook or a shell therefore lands in an account that cannot read the VBL/VTL databases,
//   the integration database or the environment of the core processes.
//   If the core exits the container exits (Render restarts it); a workbench service that exits is restarted with back-off.
import { spawn, spawnSync } from 'node:child_process';

const E = process.env;
const DATA = E.MAU_DATA_DIR || '/data';
const mb = (n) => `--max-old-space-size=${n}`;
const want = new Set((E.MAU_VTL_WORKBENCH ?? 'netlab,ailab,terminal').split(',').map((s) => s.trim()).filter(Boolean));
const num = (v, d) => (v === undefined || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const secret = E.MAU_VTL_SECRET || '';

const clean = (extra) => ({ PATH: '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'C.UTF-8', TZ: E.TZ || 'UTC', NODE_ENV: 'production', VTL_SECRET: secret, ...extra });

const services = {
  netlab: {
    user: 'lab', cwd: '/app/vtl', args: [mb(num(E.MAU_NETLAB_HEAP_MB, 128)), 'microservices/netlab/server.mjs'],
    env: clean({ HOME: `${DATA}/netlab`, NET_HOST: '127.0.0.1', NET_PORT: '4400', NET_DATA: `${DATA}/netlab`, NET_USER_QUOTA_MB: E.NET_USER_QUOTA_MB || '32' }),
  },
  ailab: {
    user: 'lab', cwd: '/app/vtl', args: [mb(num(E.MAU_AILAB_HEAP_MB, 160)), 'microservices/ailab/server.mjs'],
    env: clean({ HOME: `${DATA}/ailab`, AIL_HOST: '127.0.0.1', AIL_PORT: '4300', AIL_DATA: `${DATA}/ailab`,
      AIL_WORKERS: E.AIL_WORKERS || '1', AIL_WORKER_HEAP_MB: E.AIL_WORKER_HEAP_MB || '256', AIL_JOB_TIMEOUT_S: E.AIL_JOB_TIMEOUT_S || '300',
      AIL_MAX_RUNNING_PER_USER: E.AIL_MAX_RUNNING_PER_USER || '1', AIL_USER_QUOTA_MB: E.AIL_USER_QUOTA_MB || '64', AIL_DATASET_MAX_MB: E.AIL_DATASET_MAX_MB || '8' }),
  },
  terminal: {
    user: 'term', cwd: '/app/vtl', args: [mb(num(E.MAU_TERMINAL_HEAP_MB, 128)), 'microservices/terminal/server.mjs'],
    env: clean({ HOME: `${DATA}/terminal`, TERM_HOST: '127.0.0.1', TERM_PORT: '4200', TERM_PROXY_PORT: '4201', TERM_PREVIEW_PORT: '4202', TERM_DATA: `${DATA}/terminal`,
      TERM_VTL_API: 'http://127.0.0.1:4100/vtl/api/v1', TERM_PORT_BASE: E.TERM_PORT_BASE || '20000', TERM_ALLOW_UNSAFE: E.TERM_ALLOW_UNSAFE || '',
      TERM_MAX_SESSIONS: E.TERM_MAX_SESSIONS || '2', TERM_MAX_SESSIONS_TOTAL: E.TERM_MAX_SESSIONS_TOTAL || '12', TERM_MEM_LIMIT_MB: E.TERM_MEM_LIMIT_MB || '192',
      TERM_DISK_QUOTA_MB: E.TERM_DISK_QUOTA_MB || '256', TERM_MAX_PROCS: E.TERM_MAX_PROCS || '128', TERM_CPU_SECONDS: E.TERM_CPU_SECONDS || '900' }),
  },
};

const log = (name, line) => process.stdout.write(`[${name}] ${line}\n`);
const children = new Map();
let stopping = false;

function start(name, def, { restart }) {
  const argv = ['--reuid', def.user, '--regid', def.user, '--init-groups', 'node', ...def.args];
  const child = spawn('setpriv', argv, { cwd: def.cwd, env: def.env, stdio: ['ignore', 'pipe', 'pipe'] });
  children.set(name, child);
  const pipe = (s) => { let buf = ''; s.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { log(name, buf.slice(0, i)); buf = buf.slice(i + 1); } }); };
  pipe(child.stdout); pipe(child.stderr);
  const born = Date.now();
  child.on('exit', (code, sig) => {
    children.delete(name);
    if (stopping) return;
    log(name, `exited (${sig || code})`);
    if (!restart) { stop(code === 0 ? 1 : (code || 1)); return; }
    def.tries = (Date.now() - born > 60000) ? 0 : (def.tries || 0) + 1;
    setTimeout(() => !stopping && start(name, def, { restart }), Math.min(30000, 1000 * 2 ** Math.min(def.tries, 5)));
  });
}

function stop(code = 0) {
  if (stopping) return; stopping = true;
  for (const [, c] of children) c.kill('SIGTERM');
  setTimeout(() => { for (const [, c] of children) c.kill('SIGKILL'); process.exit(code); }, 8000).unref();
  const wait = setInterval(() => { if (!children.size) { clearInterval(wait); process.exit(code); } }, 200);
}
process.on('SIGTERM', () => stop(0)); process.on('SIGINT', () => stop(0));

// The core first (it owns the health check Render uses), then the workbench services.
const core = { user: 'mau', cwd: '/app', args: ['launcher/platform.mjs', 'start', 'all', '--mode', 'production'], env: { ...E } };
start('core', core, { restart: false });
// The Terminal gives learners a real shell, so it refuses to run in production without kernel isolation (user namespaces).
// Some hosts (Render among them) do not allow that. Say so once instead of crash-looping; TERM_ALLOW_UNSAFE=1 is the owner's explicit choice.
function terminalHostOk() {
  if (/^(1|true|yes|on)$/i.test(E.TERM_ALLOW_UNSAFE || '')) { log('supervisor', 'terminal: TERM_ALLOW_UNSAFE is set, so shells run WITHOUT namespace isolation'); return true; }
  const r = spawnSync('setpriv', ['--reuid', 'term', '--regid', 'term', '--init-groups', 'unshare', '-Urmpf', '--kill-child', '--mount-proc', 'true'], { encoding: 'utf8', timeout: 8000 });
  if (r.status === 0) return true;
  log('supervisor', `terminal NOT started: this host does not allow user namespaces (${String(r.stderr || r.error || 'unshare failed').trim().split('\n')[0]}). Learners would share one account without isolation. Set TERM_ALLOW_UNSAFE=1 only if you accept that, or run the Terminal on a host that allows namespaces.`);
  return false;
}
for (const name of Object.keys(services)) {
  if (!want.has(name)) { log('supervisor', `${name} disabled (MAU_VTL_WORKBENCH)`); continue; }
  if (name === 'terminal' && !terminalHostOk()) continue;
  start(name, services[name], { restart: true });
}
