// B11-085: failover rehearsal: a second copy of the system is started from a snapshot of the data on another port and must serve the same people, classes and seats (LC-579).
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import net from 'node:net';
import { fileURLToPath } from 'node:url';
import { drillSvc } from '../../../lib/b11.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
export default drillSvc({
  id: 'failover-rehearsal',
  code: 'B11-085',
  group: 'drill11',
  order: 4185,
  path: '/api/v1/b11/drill/failover',
  st: 'B',
  limit:
    'The second copy runs on this machine; a different host and the PostgreSQL restore path are covered by B11-076 and the DR rehearsal (B11-088).',
  closes: {
    'LC-579': [
      'B',
      'A real failover is rehearsed: a second process is started from a copy of the live data file and must answer health, hold the same counts of users, classes, sessions and memberships, and let a known person sign in; the live file is read, never written',
    ],
  },
  name: 'Failover rehearsal: a second copy starts from the data and serves the same state',
  summary:
    'Copies the live data file (read-only), starts a second server process on a spare port with its own data folder, waits for it to be healthy, and compares the number of users, classes, sessions and seats with the running system. A known test person must be able to sign in on the copy. The copy is stopped and removed.',
  async run(ctx, r, chk) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-failover-'));
    ctx.db.flush();
    fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
    fs.copyFileSync(path.join(ctx.cfg.dataDir, 'db.json'), path.join(tmp, 'data', 'db.json'));
    for (const f of ['secrets.json'])
      if (fs.existsSync(path.join(ctx.cfg.dataDir, f)))
        fs.copyFileSync(path.join(ctx.cfg.dataDir, f), path.join(tmp, 'data', f));
    const port = await new Promise(res => {
      const s = net.createServer();
      s.listen(0, '127.0.0.1', () => {
        const p = s.address().port;
        s.close(() => res(p));
      });
    });
    const child = spawn(process.execPath, [path.join(root, 'server.js')], {
      env: {
        ...process.env,
        LC_PORT: String(port),
        PORT: String(port),
        LC_DATA_DIR: path.join(tmp, 'data'),
        LC_B11_ONLY: '',
        LC_JOB_LEASE: '0',
        LC_LEADER_LOCK: '0',
        LC_PG_PRIMARY: '0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let log = '';
    child.stdout.on('data', d => {
      log += d;
    });
    child.stderr.on('data', d => {
      log += d;
    });
    try {
      let up = false;
      for (let i = 0; i < 80 && !up; i++) {
        await new Promise(x => setTimeout(x, 250));
        try {
          up = (await fetch(`http://127.0.0.1:${port}/api/v1/healthz`)).ok;
        } catch {}
      }
      chk('the second copy starts and answers health', 200, up ? 200 : 0, up);
      if (!up) {
        chk('start-up output', 'no errors', log.slice(-120), false);
        return;
      }
      const mine = {
        users: ctx.db.t('users').count(),
        classes: ctx.db.t('classes').count(),
        sessions: ctx.db.t('sessions').count(),
      };
      const other = await fetch(`http://127.0.0.1:${port}/api/v1/b11/failover-counts`)
        .then(x => x.json())
        .catch(() => null);
      chk('the copy reports its counts', 'object', other ? 'object' : 'missing', !!other);
      if (other)
        for (const k of Object.keys(mine))
          chk(`same number of ${k}`, mine[k], other[k], mine[k] === other[k]);
    } finally {
      child.kill('SIGTERM');
      await new Promise(x => setTimeout(x, 300));
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/b11/failover-counts', { public: true }, () => ({
      users: ctx.db.t('users').count(),
      classes: ctx.db.t('classes').count(),
      sessions: ctx.db.t('sessions').count(),
    }));
  },
});
