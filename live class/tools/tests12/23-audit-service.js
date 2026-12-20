// B12-006 (LC-316/LC-544): the separate audit service process verifies, signs, detects tampering and the app links to it.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawn } from 'node:child_process';
const ROOT = path.resolve(path.dirname(decodeURIComponent(new URL(import.meta.url).pathname)), '../..');
const run = (args, opts = {}) => {
  try {
    return {
      code: 0,
      out: execFileSync(process.execPath, [path.join(ROOT, 'tools/audit-service.js'), ...args], {
        encoding: 'utf8',
        stdio: 'pipe',
        ...opts,
      }),
    };
  } catch (e) {
    return { code: e.status, out: String(e.stdout) + String(e.stderr) };
  }
};
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1 } = W;
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-audsvc-'));
  const svcDir = path.join(ctx.cfg.dataDir, 'audit-service');
  const A = [
    '--ledger',
    ctx.audit.dir,
    '--anchor',
    path.join(base, 'anchor'),
    '--keys',
    path.join(svcDir, 'keys'),
    '--out',
    svcDir,
  ];
  ctx.audit.append({ type: 'b12.audsvc_probe', payload: { n: 1 } });
  const r1 = run([...A, '--once']);
  ok(
    r1.code === 0 && JSON.parse(r1.out).signedSeq > 0,
    'B12-006 the separate process verifies the whole live ledger and signs a checkpoint: ' +
      r1.out.trim().slice(0, 120),
  );
  const cps = fs
    .readFileSync(path.join(base, 'anchor', 'checkpoints.jsonl'), 'utf8')
    .trim()
    .split('\n')
    .map(JSON.parse);
  ok(
    cps.at(-1).signer === 'audit-service' && cps.at(-1).seq <= ctx.audit.tip().seq && cps.at(-1).seq > 0,
    'B12-006 the checkpoint is in its own anchor folder, signed by its own key',
  );
  ok(
    !fs
      .readdirSync(path.join(ctx.cfg.dataDir, 'keys'))
      .some(f => cps.at(-1).keyId && f.startsWith(cps.at(-1).keyId)),
    'B12-006 the application’s key folder does not contain the signing key',
  );
  // a checkpoint written by the service verifies with the offline tool when the service's public registry is added
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-audv-'));
  fs.cpSync(ctx.audit.dir, path.join(tmpData, 'ledger'), { recursive: true });
  fs.mkdirSync(path.join(tmpData, 'anchor'));
  fs.copyFileSync(
    path.join(base, 'anchor', 'checkpoints.jsonl'),
    path.join(tmpData, 'anchor', 'checkpoints.jsonl'),
  );
  fs.mkdirSync(path.join(tmpData, 'keys'));
  fs.writeFileSync(path.join(tmpData, 'keys', 'registry.json'), '{"keys":[]}');
  let v;
  try {
    v = execFileSync(
      process.execPath,
      [path.join(ROOT, 'tools/verify-ledger.js'), tmpData, path.join(svcDir, 'keys', 'registry.json')],
      { encoding: 'utf8' },
    );
  } catch (e) {
    v = String(e.stdout);
  }
  ok(
    /^OK/.test(v),
    'B12-006 tools/verify-ledger.js accepts the service’s checkpoints with its public key: ' +
      v.trim().slice(0, 100),
  );
  // tamper: change one event in a copy and the service refuses to sign
  const evil = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-audevil-'));
  fs.cpSync(ctx.audit.dir, evil, { recursive: true });
  const lf = path.join(evil, 'ledger.jsonl');
  const lines = fs.readFileSync(lf, 'utf8').split('\n');
  const e = JSON.parse(lines[3]);
  e.type = 'forged.event';
  lines[3] = JSON.stringify(e);
  fs.writeFileSync(lf, lines.join('\n'));
  const r2 = run([
    '--ledger',
    evil,
    '--anchor',
    path.join(evil, 'anc'),
    '--keys',
    path.join(evil, 'k'),
    '--once',
  ]);
  ok(
    r2.code === 2 && /TAMPERED/.test(r2.out) && /"at":4/.test(r2.out),
    'B12-006 an altered event is found at its sequence number and nothing is signed: ' +
      r2.out.trim().slice(0, 100),
  );
  ok(
    !fs.existsSync(path.join(evil, 'anc', 'checkpoints.jsonl')),
    'B12-006 a broken ledger gets no checkpoint',
  );
  // app link
  let s = await call(adm.token, 'GET', '/api/v1/b12/arch/audit-service');
  ok(
    s.s === 200 &&
      s.j.result?.state === 'ok' &&
      s.j.result.verifiedSeq > 0 &&
      s.j.result.externalKeysKnown >= 1,
    'B12-006 the application page shows the service report: ' + JSON.stringify(s.j).slice(0, 260),
  );
  ctx.checkpoints.local('forced');
  const before = ctx.checkpoints.read().length;
  await call(adm.token, 'POST', '/api/v1/b12/arch/audit-service/mode', { external: true });
  ctx.audit.append({ type: 'b12.probe2', payload: {} });
  const n1 = ctx.checkpoints.checkpoint('periodic');
  ok(
    n1 === null && ctx.checkpoints.read().length === before,
    'B12-006 with the external signer on, the application writes no checkpoint of its own',
  );
  await call(adm.token, 'POST', '/api/v1/b12/arch/audit-service/mode', { external: false });
  ok(!!ctx.checkpoints.checkpoint('periodic'), 'B12-006 with it off, the application signs again (fallback)');
  ok(
    (await call(st1.token, 'GET', '/api/v1/b12/arch/audit-service')).s === 403,
    'B12-006 students cannot read it',
  );
  // a long-running service keeps going and picks up new events
  const p = spawn(process.execPath, [path.join(ROOT, 'tools/audit-service.js'), ...A, '--interval', '300'], {
    stdio: 'ignore',
  });
  await new Promise(x => setTimeout(x, 800));
  ctx.audit.append({ type: 'b12.probe3', payload: {} });
  await new Promise(x => setTimeout(x, 900));
  const st = JSON.parse(fs.readFileSync(path.join(svcDir, 'status.json'), 'utf8'));
  p.kill('SIGTERM');
  ok(
    st.verifiedSeq === ctx.audit.tip().seq && st.signedSeq === st.verifiedSeq,
    'B12-006 the long-running service follows new events and signs them',
  );
}
