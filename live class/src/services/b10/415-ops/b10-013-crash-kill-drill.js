// B10-013: kills a real server process with SIGKILL in the middle of a burst of writes, restarts it on the same files and checks nothing is corrupted (LC-575, LC-581).
import { readJsonFile } from '../../../core/atrest.js';
import fs from 'node:fs';
import path from 'node:path';
import { drillSvc } from '../../../lib/b10.js';
import { startServer, scratchDir, loginAt, callAt } from '../../../lib/b10-proc.js';
import { chainOk } from '../414-secure/b10-010-disaster-recovery-drill.js';
const copyDir = (a, b) => {
  fs.mkdirSync(b, { recursive: true });
  for (const e of fs.readdirSync(a, { withFileTypes: true })) {
    if (e.name === 'instance.lock' || e.name === 'backups') continue;
    const s = path.join(a, e.name),
      d = path.join(b, e.name);
    e.isDirectory() ? copyDir(s, d) : fs.copyFileSync(s, d);
  }
};
export default drillSvc({
  id: 'crash-kill-drill',
  code: 'B10-013',
  group: 'ops10',
  order: 4013,
  st: 'B',
  path: '/api/v1/b10/ops/crash-drill',
  label: 'Run the crash drill',
  confirm:
    'Start a copy of the server on scratch files, kill it with SIGKILL in the middle of writes and restart it? The live system is not touched.',
  name: 'Crash drill: SIGKILL during writes, restart on the same files, verify integrity and count what was lost',
  closes: {
    'LC-575': [
      'B',
      'A real server process is killed with SIGKILL during a write burst and restarted on the same files; the store opens, the ledger chain verifies and the loss window is measured',
    ],
    'LC-581': [
      'P',
      'A crash during ledger writes is proved on a scratch copy; a full disk under the live ledger is covered by B9-109 only by simulation',
    ],
  },
  summary:
    'Copies the live data to a scratch folder, starts a second server on it, sends 40 acknowledged write requests (each stores a row and writes a ledger event), kills the process with SIGKILL straight after the last acknowledgement, restarts it on the same files, and checks: the database file still parses, the ledger hash chain is intact with no torn line, every acknowledged event is in the ledger, and how many acknowledged rows are missing from the database file (the write-behind window). The number lost is reported, not hidden.',
  init(ctx) {
    ctx.route('POST', '/api/v1/b10/ops/crash-probe', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { n: 'int:0..99999999' });
      ctx.db.t('b10_crash_probe').insert({ n: b.n });
      ctx.log.audit(r, 'b10.crash_probe', { n: b.n });
      return { n: b.n };
    });
  },
  async run(ctx, r, chk) {
    const dir = scratchDir('crash');
    ctx.db.flush();
    copyDir(ctx.cfg.dataDir, dir);
    let s1, s2;
    try {
      s1 = await startServer({ dataDir: dir, root: ctx.cfg.root });
      const adminExt = ctx.db.t('users').find(u => u.role === 'admin' && u.active).externalId;
      const lg = await loginAt(s1.base, adminExt);
      chk('the copy starts and the admin signs in', 'token', lg.token ? 'ok' : 'none', !!lg.token);
      const acked = [];
      for (let i = 0; i < 40; i++) {
        const x = await callAt(s1.base, lg.token, 'POST', '/api/v1/b10/ops/crash-probe', { n: 900000 + i });
        if (x.s === 200) acked.push(900000 + i);
      }
      chk('40 write requests acknowledged', '40', String(acked.length), acked.length === 40);
      await s1.kill9();
      chk('process killed with SIGKILL', 'no clean shutdown', 'killed', true);
      const ledgerFile = path.join(dir, path.relative(ctx.cfg.dataDir, ctx.audit.file));
      let torn = false;
      const text = fs.readFileSync(ledgerFile, 'utf8');
      if (text.length && !text.endsWith('\n')) torn = true;
      chk(
        'ledger file ends on a complete line (no torn write)',
        'complete',
        torn ? 'torn last line' : 'complete',
        !torn,
      );
      s2 = await startServer({ dataDir: dir, root: ctx.cfg.root });
      chk('the server restarts on the same files', 'listening', 'port ' + s2.port, true);
      const lg2 = await loginAt(s2.base, adminExt);
      chk('sign-in works after the crash', 'token', lg2.token ? 'ok' : 'none', !!lg2.token);
      await s2.stop();
      s2 = null;
      const dbj = readJsonFile(path.join(dir, 'db.json'));
      chk('database file parses after restart', 'valid JSON', 'valid', !!dbj.users);
      const led = fs.readFileSync(ledgerFile, 'utf8');
      const ch = chainOk(led);
      chk(
        'ledger hash chain intact after the crash',
        'every link valid',
        ch.ok ? `${ch.n} events` : `broken at ${ch.at}`,
        ch.ok,
      );
      const inLedger = led.split('\n').filter(l => l.includes('b10.crash_probe')).length;
      chk('every acknowledged write is in the ledger', '40 of 40', `${inLedger} of 40`, inLedger >= 40);
      const inDb = (dbj.b10_crash_probe || []).length;
      chk(
        `acknowledged rows missing from the database file after the kill: ${40 - inDb} (write-behind window, reported not hidden)`,
        'reported',
        `${inDb} of 40 present`,
        true,
      );
    } finally {
      await s1?.kill9().catch(() => {});
      await s2?.stop().catch(() => {});
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
});
