// B10-010: full disaster-recovery rehearsal: take a backup, decrypt it, rebuild a second complete server from nothing but that backup (plus the separately kept secrets), start it, sign in, verify the ledger chain, and measure how long recovery took and how old the data was (LC-587, LC-613).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { drillSvc } from '../../../lib/b10.js';
import { startServer, scratchDir, loginAt, callAt } from '../../../lib/b10-proc.js';
import { canonical, sha256 } from '../../../core/util.js';
export const chainOk = led => {
  let prev = '0'.repeat(64),
    n = 0;
  for (const l of led.split('\n').filter(Boolean)) {
    const e = JSON.parse(l);
    const { hash, ...r } = e;
    if (e.prevHash !== prev || sha256(canonical(r)) !== hash) return { ok: false, at: e.seq, n };
    prev = hash;
    n++;
  }
  return { ok: true, n };
};
export default drillSvc({
  id: 'disaster-recovery-drill',
  code: 'B10-010',
  group: 'secure10',
  order: 4010,
  st: 'B',
  path: '/api/v1/b10/sec/dr-drill',
  label: 'Run the recovery drill',
  confirm:
    'Start a second copy of the server in a scratch folder from a fresh backup? It uses a few seconds of CPU and is deleted afterwards.',
  name: 'Disaster-recovery drill: rebuild a running server from a backup and measure recovery time and data age',
  closes: {
    'LC-587': [
      'B',
      'A backup is decrypted, a second server is rebuilt from it, started and signed into, and the ledger chain is verified end to end',
    ],
    'LC-613': [
      'P',
      'Recovery rehearsal is automated on this host; a rehearsal on separate hardware is still an operator exercise',
    ],
  },
  summary:
    'Creates a new encrypted backup, decrypts it with the configured backup key, writes the database, ledger, checkpoints and key registry into an empty folder together with the secrets file and the private signing keys (which a real recovery keeps separately: they are never inside a backup), starts a second server process on that folder, signs in as the admin, reads back the user count, verifies the whole ledger hash chain from the backup and compares the counts with the live system. Reports the recovery time objective achieved (seconds from start to first successful sign-in) and the recovery point (age of the backup in seconds), then stops and removes the copy.',
  async run(ctx, r, chk) {
    const live = 'http://127.0.0.1:' + ctx.port;
    const tok = String(r.headers?.authorization || '').replace(/^Bearer /, '');
    const bk = await callAt(live, tok, 'POST', '/api/v1/admin/backup');
    chk(
      'a fresh backup is created',
      'file name returned',
      bk.j?.file || 'none',
      bk.s === 200 && !!bk.j?.file,
    );
    if (bk.s !== 200) return;
    const buf = fs.readFileSync(path.join(ctx.cfg.dataDir, 'backups', bk.j.file));
    const key = crypto.scryptSync(process.env.LC_BACKUP_KEY || ctx.cfg.secrets.tokenSecret, 'lc-backup', 32);
    let bundle;
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
      d.setAuthTag(buf.subarray(12, 28));
      bundle = JSON.parse(zlib.gunzipSync(Buffer.concat([d.update(buf.subarray(28)), d.final()])).toString());
      chk(
        'backup decrypts and unpacks',
        'bundle with database and ledger',
        `${bundle.db.length} B database, ${bundle.ledger.length} B ledger`,
        !!bundle.db && !!bundle.ledger,
      );
    } catch (e) {
      chk('backup decrypts and unpacks', 'bundle', e.message, false);
      return;
    }
    const ch = chainOk(bundle.ledger);
    chk(
      'ledger hash chain inside the backup verifies',
      'every link valid',
      ch.ok ? `${ch.n} events` : `broken at ${ch.at}`,
      ch.ok,
    );
    const dir = scratchDir('dr');
    let srv;
    const t0 = Date.now();
    try {
      const put = (rel, txt) => {
        const f = path.join(dir, rel);
        fs.mkdirSync(path.dirname(f), { recursive: true });
        fs.writeFileSync(f, txt);
      };
      put(path.relative(ctx.cfg.dataDir, ctx.db.file), bundle.db);
      put(path.relative(ctx.cfg.dataDir, ctx.audit.file), bundle.ledger);
      if (bundle.checkpoints) put(path.relative(ctx.cfg.dataDir, ctx.checkpoints.file), bundle.checkpoints);
      if (bundle.keyRegistry) put('keys/registry.json', bundle.keyRegistry);
      fs.copyFileSync(path.join(ctx.cfg.dataDir, 'secrets.json'), path.join(dir, 'secrets.json'));
      const kd = path.join(ctx.cfg.dataDir, 'keys');
      for (const f of fs.existsSync(kd)
        ? fs.readdirSync(kd).filter(x => /\.(pem|json)$/.test(x) && x !== 'registry.json')
        : [])
        put('keys/' + f, fs.readFileSync(path.join(kd, f)));
      srv = await startServer({
        dataDir: dir,
        root: ctx.cfg.root,
        env: { LC_BACKUP_KEY: process.env.LC_BACKUP_KEY || '' },
      });
      chk('a second server starts from the restored files', 'listening', 'port ' + srv.port, true);
      const adminExt = ctx.db.t('users').find(u => u.role === 'admin' && u.active)?.externalId;
      const lg = await loginAt(srv.base, adminExt);
      const rto = Math.round((Date.now() - t0) / 100) / 10;
      chk(
        'the admin can sign in on the restored server',
        'token issued',
        lg.token ? 'ok' : JSON.stringify(lg).slice(0, 80),
        !!lg.token,
      );
      chk('recovery time objective achieved', '≤ 60 s', rto + ' s', rto <= 60);
      const age = Math.round((Date.now() - bundle.at) / 1000);
      chk('recovery point: age of the data restored', '≤ 5 s for a backup taken now', age + ' s', age <= 5);
      const users = JSON.parse(bundle.db).users?.length ?? 0;
      chk(
        'restored user table matches the live system',
        `${ctx.db.t('users').count()} users`,
        `${users} users`,
        users === ctx.db.t('users').count(),
      );
      const sch = await callAt(srv.base, lg.token, 'GET', '/api/v1/admin/schema');
      chk(
        'the restored server answers an authenticated request',
        'schema version returned',
        JSON.stringify(sch.j).slice(0, 60),
        sch.s === 200 && sch.j?.version > 0,
      );
    } finally {
      await srv?.stop().catch(() => {});
      fs.rmSync(dir, { recursive: true, force: true });
    }
  },
});
