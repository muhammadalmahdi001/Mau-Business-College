// B7-014: copies the live data directory, starts a second server on the copy, and proves it boots with the same services and an unbroken ledger.
import { readJsonFile } from '../../../core/atrest.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { svc, act, drillGuard, checkRow, drillCols, drillSummary, saveDrill } from '../../../lib/b7.js';
import { verifyTail } from '../111-ops/b7-002-unclean-shutdown-detector.js';
const ISOLATE = [
  'LC_ANCHOR_DIR',
  'LC_WITNESS_DIR',
  'LC_ANCHOR_MIRROR',
  'LC_BACKUP_COPY_DIR',
  'LC_PORTAL_WEBHOOK',
  'LC_SMTP_HOST',
  'LC_PORTAL_URL',
  'LC_PORTAL_KEY',
  'LC_ALERT_WEBHOOK',
  'LC_TLS_CERT',
  'LC_TLS_KEY',
];
const copyDir = (a, b, skip = []) => {
  fs.mkdirSync(b, { recursive: true });
  for (const e of fs.readdirSync(a, { withFileTypes: true })) {
    if (skip.includes(e.name)) continue;
    const s = path.join(a, e.name),
      d = path.join(b, e.name);
    if (e.isDirectory()) copyDir(s, d, skip);
    else fs.copyFileSync(s, d);
  }
};
export default svc({
  id: 'restart-rehearsal-drill',
  code: 'B7-014',
  closes: {
    'LC-575': ['P', 'Restart rehearsed on a copy of real data; a crash during a write is not simulated'],
  },
  group: 'drill7',
  order: 821,
  who: ['admin'],
  name: 'Restart rehearsal: a copy of the data boots in a second process with the same services and an unbroken ledger',
  summary:
    'Flushes the store, copies the data directory (without logs and recordings) to a temporary folder, starts `node server.js` on that copy with outside integrations switched off, waits for it to listen, and compares: service count, core table row counts, ledger prefix identical to the original, and the whole ledger chain valid after the child stops.',
  actions: [
    act(
      'run',
      'Run the rehearsal',
      'POST',
      '/api/v1/b7/drill/restart-rehearsal',
      { type: 'table', rows: 'rows', cols: drillCols, note: 'verdict' },
      { who: ['admin'], confirm: 'Start a second server process on a copy of the data?' },
    ),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b7/drill/restart-rehearsal', { need: 'admin' }, async r => {
      drillGuard(ctx);
      const t0 = Date.now();
      ctx.db.flush();
      const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-rehearsal-'));
      const rows = [];
      try {
        copyDir(ctx.cfg.dataDir, tmp, ['logs', 'recordings', 'materials', 'backups', 'archive']);
        const ledgerFile = path.join(tmp, 'ledger', 'ledger.jsonl');
        const before = fs.existsSync(ledgerFile) ? fs.readFileSync(ledgerFile) : Buffer.alloc(0);
        const prefixHash = crypto.createHash('sha256').update(before).digest('hex');
        const db0 = readJsonFile(path.join(tmp, 'db.json'));
        const core = ['users', 'classes', 'sessions', 'attendance'];
        const env = {
          ...process.env,
          LC_DATA_DIR: tmp,
          PORT: '0',
          LC_ENV: 'rehearsal',
          LC_LOGIN_RATE: '1000',
        };
        for (const k of ISOLATE) delete env[k];
        const child = spawn(process.execPath, [path.join(ctx.cfg.root, 'server.js')], {
          env,
          cwd: ctx.cfg.root,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        let out = '',
          err = '';
        child.stdout.on('data', d => {
          out += d;
        });
        child.stderr.on('data', d => {
          err += d;
        });
        const line = await new Promise(ok => {
          const t = setTimeout(() => ok(null), 40000);
          const iv = setInterval(() => {
            const m = /services=(\d+) features=(\d+)/.exec(out);
            if (m) {
              clearTimeout(t);
              clearInterval(iv);
              ok(m);
            }
          }, 200);
          child.on('exit', () => {
            clearTimeout(t);
            clearInterval(iv);
            ok(/services=(\d+) features=(\d+)/.exec(out));
          });
        });
        rows.push(
          checkRow(
            'second process reached “listening”',
            'yes',
            line ? 'yes' : 'no: ' + (err || out).slice(0, 120),
            !!line,
          ),
        );
        if (line) {
          rows.push(
            checkRow(
              'service count equal to original',
              ctx.services.length,
              line[1],
              +line[1] === ctx.services.length,
            ),
          );
          const port = /localhost:(\d+)/.exec(out)?.[1];
          let h = 0;
          try {
            const res = await fetch(`http://127.0.0.1:${port}/api/v1/healthz`);
            h = res.status;
          } catch {}
          rows.push(checkRow('child health probe answers', '200', h, h === 200));
        }
        child.kill('SIGTERM');
        await new Promise(ok => {
          const t = setTimeout(() => {
            child.kill('SIGKILL');
            ok();
          }, 8000);
          child.on('exit', () => {
            clearTimeout(t);
            ok();
          });
        });
        const after = fs.existsSync(ledgerFile) ? fs.readFileSync(ledgerFile) : Buffer.alloc(0);
        const prefixOk =
          crypto.createHash('sha256').update(after.subarray(0, before.length)).digest('hex') === prefixHash;
        rows.push(
          checkRow(
            'ledger prefix unchanged by the restart',
            'identical',
            prefixOk ? 'identical' : 'changed',
            prefixOk,
          ),
        );
        const events = after
          .toString('utf8')
          .split('\n')
          .filter(Boolean)
          .map(l => JSON.parse(l));
        const v = verifyTail(events, Infinity);
        rows.push(
          checkRow(
            'ledger chain valid after restart',
            'valid',
            v.ok ? `valid (${v.checked} events)` : 'broken at seq ' + v.bad?.seq,
            v.ok,
          ),
        );
        const db1 = readJsonFile(path.join(tmp, 'db.json'));
        for (const t of core)
          rows.push(
            checkRow(
              `table ${t} row count kept`,
              (db0[t] || []).length,
              (db1[t] || []).length,
              (db1[t] || []).length >= (db0[t] || []).length,
            ),
          );
      } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
      }
      const o = drillSummary(rows);
      saveDrill(ctx, 'restart-rehearsal', r, o, Date.now() - t0);
      return o;
    });
  },
});
