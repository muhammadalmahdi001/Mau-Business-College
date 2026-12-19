// LC-600 signed audit checkpoints: signatures, key rotation, tampering, truncation, the offline verifier.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { withServer } from './_h.js';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const canon = v =>
  v === null || typeof v !== 'object'
    ? JSON.stringify(v)
    : Array.isArray(v)
      ? '[' + v.map(canon).join(',') + ']'
      : '{' +
        Object.keys(v)
          .filter(k => v[k] !== undefined)
          .sort()
          .map(k => JSON.stringify(k) + ':' + canon(v[k]))
          .join(',') +
        '}';
const ev = ctx => {
  for (let i = 0; i < 6; i++) ctx.audit.append({ type: 'unit.cp', payload: { i } });
};
const cpLines = ctx => fs.readFileSync(ctx.checkpoints.file, 'utf8').split('\n').filter(Boolean);
const setCps = (ctx, ls) => fs.writeFileSync(ctx.checkpoints.file, ls.join('\n') + '\n');
const kinds = ctx => ctx.auditVerify().findings.map(f => f.kind);
test('a fresh checkpoint is signed with an Ed25519 key and verifies', () =>
  withServer(ctx => {
    ev(ctx);
    const cp = ctx.checkpoints.checkpoint('unit');
    assert.ok(cp && cp.sig && cp.keyId);
    const k = ctx.checkpoints.registry().keys.find(x => x.id === cp.keyId);
    const { sig, ...body } = cp;
    assert.equal(
      crypto.verify(
        null,
        Buffer.from(canon(body)),
        crypto.createPublicKey(k.publicPem),
        Buffer.from(sig, 'base64'),
      ),
      true,
    );
    assert.equal(ctx.auditVerify().ok, true);
  }));
test('a checkpoint binds the sequence number and the hash of that event', () =>
  withServer(ctx => {
    ev(ctx);
    const cp = ctx.checkpoints.checkpoint('unit');
    const at = ctx.audit.read()[cp.seq - 1];
    assert.ok(
      at && at.hash === cp.hash,
      'the event at the checkpoint’s sequence number has the checkpoint’s hash',
    );
    assert.ok(cp.seq <= ctx.audit.tip().seq);
  }));
test('changing the sequence number or the hash inside a checkpoint breaks its signature', () =>
  withServer(ctx => {
    ev(ctx);
    ctx.checkpoints.checkpoint('unit');
    const ls = cpLines(ctx);
    const c = JSON.parse(ls.at(-1));
    c.seq -= 1;
    ls[ls.length - 1] = JSON.stringify(c);
    setCps(ctx, ls);
    assert.ok(kinds(ctx).includes('invalid_signature'));
    const c2 = JSON.parse(cpLines(ctx).at(-1));
    c2.seq += 1;
    c2.hash = 'a'.repeat(64);
    const l2 = cpLines(ctx);
    l2[l2.length - 1] = JSON.stringify(c2);
    setCps(ctx, l2);
    assert.ok(kinds(ctx).includes('invalid_signature'));
  }));
test('a checkpoint signed by a key that is not in the registry is rejected', () =>
  withServer(ctx => {
    ev(ctx);
    const cp = ctx.checkpoints.checkpoint('unit');
    const { privateKey } = crypto.generateKeyPairSync('ed25519');
    const { sig, ...body } = cp;
    body.keyId = 'attacker-key';
    const forged = {
      ...body,
      sig: crypto.sign(null, Buffer.from(canon(body)), privateKey).toString('base64'),
    };
    const ls = cpLines(ctx);
    ls[ls.length - 1] = JSON.stringify(forged);
    setCps(ctx, ls);
    assert.ok(kinds(ctx).includes('unknown_key'));
  }));
test('a checkpoint signed by a registered key but over a different ledger tip is a mismatch', () =>
  withServer(ctx => {
    ev(ctx);
    ctx.checkpoints.checkpoint('unit');
    const ls = fs.readFileSync(ctx.audit.file, 'utf8').split('\n').filter(Boolean);
    const i = ls.length - 3;
    const e = JSON.parse(ls[i]);
    e.payload = { i: 'changed' };
    const { hash, ...rest } = e;
    e.hash = crypto.createHash('sha256').update(canon(rest)).digest('hex');
    ls[i] = JSON.stringify(e);
    fs.writeFileSync(ctx.audit.file, ls.join('\n') + '\n');
    const k = kinds(ctx);
    assert.ok(k.includes('broken_chain') || k.includes('checkpoint_mismatch'), k.join());
  }));
test('rolling the ledger back below a signed checkpoint is detected', () =>
  withServer(ctx => {
    ev(ctx);
    const cp = ctx.checkpoints.checkpoint('unit');
    const ls = fs.readFileSync(ctx.audit.file, 'utf8').split('\n').filter(Boolean);
    fs.writeFileSync(ctx.audit.file, ls.slice(0, cp.seq - 3).join('\n') + '\n');
    assert.ok(kinds(ctx).includes('checkpoint_mismatch'));
  }));
test('key rotation: old checkpoints still verify with the old key and new ones use the new key', () =>
  withServer(ctx => {
    ev(ctx);
    const before = ctx.checkpoints.checkpoint('before');
    const id = ctx.checkpoints.rotate();
    ev(ctx);
    const after = ctx.checkpoints.checkpoint('after');
    assert.notEqual(after.keyId, before.keyId);
    assert.equal(after.keyId, id);
    const keys = ctx.checkpoints.registry().keys;
    assert.ok(
      keys.some(k => k.id === before.keyId && k.retiredAt),
      'old key retired but kept',
    );
    assert.equal(ctx.auditVerify().ok, true, JSON.stringify(ctx.auditVerify().findings));
  }));
test('the registry holds public keys only and the private key files are not world-readable', () =>
  withServer((ctx, api, dir) => {
    const reg = JSON.stringify(ctx.checkpoints.registry());
    assert.ok(!/PRIVATE KEY/.test(reg));
    const kd = path.join(dir, 'keys');
    for (const f of fs.readdirSync(kd).filter(f => f.endsWith('.pem')))
      assert.equal(fs.statSync(path.join(kd, f)).mode & 0o077, 0, f);
  }));
test('the offline verifier accepts an intact copy and fails a tampered one with a non-zero exit', () =>
  withServer((ctx, api, dir) => {
    ev(ctx);
    ctx.checkpoints.checkpoint('unit');
    ctx.db.flush();
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-ofl-'));
    fs.cpSync(dir, copy, { recursive: true });
    const run = () => {
      try {
        return {
          code: 0,
          out: execFileSync(process.execPath, [path.join(ROOT, 'tools/verify-ledger.js'), copy], {
            encoding: 'utf8',
            stdio: 'pipe',
          }),
        };
      } catch (e) {
        return { code: e.status, out: String(e.stdout) };
      }
    };
    const good = run();
    assert.equal(good.code, 0, good.out);
    assert.match(good.out, /^OK/);
    const lf = path.join(copy, 'ledger', 'ledger.jsonl');
    const ls = fs.readFileSync(lf, 'utf8').split('\n').filter(Boolean);
    const e = JSON.parse(ls[ls.length - 2]);
    e.type = 'tampered';
    ls[ls.length - 2] = JSON.stringify(e);
    fs.writeFileSync(lf, ls.join('\n') + '\n');
    const bad = run();
    assert.equal(bad.code, 1);
    assert.match(bad.out, /FAILED/);
  }));
