// Tests for B12-003 (encrypted data + secrets files) and B12-004 (live recording chunks sealed, finished file encrypted) — LC-380.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { boot } from '../../server.js';
import { makeLive } from '../lib/seed.js';
import { tokenFor, putChunk } from '../../src/lib/b11.js';
import { isEncrypted, fingerprint } from '../../src/core/atrest.js';
const KEY = 'ab'.repeat(32),
  KEY2 = 'cd'.repeat(32);
async function bootWith(dir, env) {
  const saved = {};
  for (const k of ['LC_AT_REST_KEY', 'LC_AT_REST_KEY_PREVIOUS', 'LC_DATA_DIR']) saved[k] = process.env[k];
  for (const k of ['LC_AT_REST_KEY', 'LC_AT_REST_KEY_PREVIOUS']) delete process.env[k];
  Object.assign(process.env, env);
  try {
    return await boot({ port: 0, dataDir: dir });
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}
const api = ctx => async (tok, method, p, body) => {
  const r = await fetch('http://127.0.0.1:' + ctx.port + p, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(tok ? { authorization: 'Bearer ' + tok } : {}),
      'x-nonce': crypto.randomBytes(8).toString('hex'),
      'x-ts': String(Date.now()),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let j = null;
  try {
    j = await r.json();
  } catch {}
  return { s: r.status, j };
};
export default async function (t) {
  const { ok } = t;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-b12-rest-'));
  // 1. a plaintext install with data in it
  let c = await bootWith(dir, {});
  c.db.t('kv').insert({ id: 'b12-marker', v: 'plaintext-marker-ST001' });
  c.db.flush();
  await c.stop();
  ok(
    !isEncrypted(fs.readFileSync(path.join(dir, 'db.json'))) &&
      fs.readFileSync(path.join(dir, 'db.json'), 'utf8').includes('plaintext-marker-ST001'),
    'B12-003 baseline: without a key the data file is plain JSON (nothing changes for existing installs)',
  );
  // 2. start with a key: the plaintext file is migrated, nothing readable is left, and the server still works
  c = await bootWith(dir, { LC_AT_REST_KEY: KEY });
  let raw = fs.readFileSync(path.join(dir, 'db.json'));
  const sraw = fs.readFileSync(path.join(dir, 'secrets.json'));
  ok(
    isEncrypted(raw) && !raw.includes('plaintext-marker-ST001') && !raw.includes('"users"'),
    'B12-003 the old plaintext data file is replaced by an encrypted one at the first start',
  );
  ok(isEncrypted(sraw) && !sraw.includes('tokenSecret'), 'B12-003 the secrets file is encrypted too');
  ok(
    c.db.t('kv').get('b12-marker')?.v === 'plaintext-marker-ST001',
    'B12-003 all data survived the migration',
  );
  let A = api(c);
  const adm = await A(null, 'POST', '/api/v1/auth/login', { externalId: 'ADM001', password: 'demo123' });
  ok(!!adm.j?.token, 'B12-003 logins work with an encrypted data file');
  let st = await A(adm.j.token, 'GET', '/api/v1/b12/rest/status');
  ok(
    st.j.result.keyConfigured &&
      st.j.result.dataFile === 'encrypted' &&
      st.j.result.secretsFile === 'encrypted' &&
      st.j.result.startedFromPlaintext &&
      st.j.result.verdict === 'protected',
    'B12-003 the status page says protected: ' + JSON.stringify(st.j.result),
  );
  const vr = await A(adm.j.token, 'POST', '/api/v1/b12/rest/verify', {});
  ok(
    vr.j.result.fileEncrypted && vr.j.result.restartWouldWork && vr.j.result.secretsReadable,
    'B12-003 the verify button proves a restart would read the file back',
  );
  // 3. live recording chunks are sealed on arrival; finalize encrypts the whole file and removes the plaintext
  c.kit
    .cfg('disk-space-guard', { warnPct: 15, criticalPct: 5, blockRecordings: true })
    .set({ blockRecordings: false });
  const live = makeLive(c, ['ST001']);
  const tr = tokenFor(c, 'TR001');
  const sid = live.session.id;
  let r = await A(tr, 'POST', `/api/v1/sessions/${sid}/recording/start`, {});
  const rid = r.j?.recording?.id || r.j?.id;
  ok(r.s === 200 || r.s === 201, 'B12-004 a recording starts (status ' + r.s + ')');
  const plainA = Buffer.from('chunk-zero-secret-media-bytes-AAAA'),
    plainB = Buffer.from('chunk-one-secret-media-bytes-BBBB');
  const p0 = await putChunk(c, tr, sid, rid, 0, plainA),
    p1 = await putChunk(c, tr, sid, rid, 1, plainB);
  ok(p0.status === 200 && p1.status === 200, 'B12-004 chunks upload as before');
  const part0 = fs.readFileSync(path.join(c.recDir(rid), '0.part'));
  ok(
    isEncrypted(part0) && !part0.includes('secret-media-bytes'),
    'B12-004 the chunk on disk is ciphertext, not the uploaded bytes',
  );
  r = await A(tr, 'POST', `/api/v1/sessions/${sid}/recordings/${rid}/finalize`, {
    totalChunks: 2,
    durationMs: 1000,
  });
  ok(
    r.j.state === 'complete' &&
      r.j.sha256 ===
        crypto
          .createHash('sha256')
          .update(Buffer.concat([plainA, plainB]))
          .digest('hex'),
    'B12-004 finalize reads the sealed chunks and the recording hash matches the original bytes',
  );
  let rec;
  for (let i = 0; i < 40; i++) {
    rec = c.db.t('recordings').get(rid);
    if (rec.enc) break;
    await new Promise(x => setTimeout(x, 100));
  }
  ok(
    !!rec.enc && !fs.existsSync(path.join(c.recDir(rid), 'recording.webm')) && fs.existsSync(rec.enc.file),
    'B12-004 right after finalize the finished file is encrypted and the plaintext is gone',
  );
  const sr = await A(adm.j.token, 'GET', '/api/v1/b12/rest/recordings');
  ok(
    sr.j.result.liveChunksSealed &&
      sr.j.result.plainChunks === 0 &&
      sr.j.result.sealedChunks >= 2 &&
      sr.j.result.plainFinalFiles === 0,
    'B12-004 the status shows no plaintext chunks or files left',
  );
  // chunks cannot be swapped between positions (bound to recording and index)
  const p1raw = fs.readFileSync(path.join(c.recDir(rid), '1.part'));
  fs.writeFileSync(path.join(c.recDir(rid), '0.part'), p1raw);
  let swapped = 'read';
  try {
    c.recChunks.read(rid, 0);
  } catch {
    swapped = 'refused';
  }
  ok(swapped === 'refused', 'B12-004 a chunk copied to another position is refused when read');
  // 4. rotation: new key + previous key re-encrypts everything, then the new key alone is enough
  await c.stop();
  c = await bootWith(dir, { LC_AT_REST_KEY: KEY2, LC_AT_REST_KEY_PREVIOUS: KEY });
  raw = fs.readFileSync(path.join(dir, 'db.json'));
  ok(
    isEncrypted(raw) && raw.subarray(6, 10).equals(fingerprint(Buffer.from(KEY2, 'hex'))),
    'B12-003 rotation: starting with the new key and the previous key rewrites the file under the new key',
  );
  A = api(c);
  const adm2 = await A(null, 'POST', '/api/v1/auth/login', { externalId: 'ADM001', password: 'demo123' });
  st = await A(adm2.j.token, 'GET', '/api/v1/b12/rest/status');
  ok(st.j.result.startedWithPreviousKey, 'B12-003 the status reports that the previous key was needed');
  const rw = await A(adm2.j.token, 'POST', '/api/v1/b12/rest/rewrite', {});
  ok(
    rw.s === 200 &&
      rw.j.result.rewritten >= 1 &&
      rw.j.result.status.dataFile === 'encrypted' &&
      rw.j.result.status.secretsFile === 'encrypted' &&
      rw.j.result.status.plaintextLeftovers.length === 0,
    'B12-003 Re-encrypt now leaves the data file, secrets file and old snapshots encrypted',
  );
  await c.stop();
  c = await bootWith(dir, { LC_AT_REST_KEY: KEY2 });
  ok(
    c.db.t('kv').get('b12-marker')?.v === 'plaintext-marker-ST001',
    'B12-003 after rotation the new key alone opens everything',
  );
  await c.stop();
  // 5. refusals: wrong key and missing key stop the server instead of starting empty
  let e1 = '';
  try {
    (await bootWith(dir, { LC_AT_REST_KEY: KEY })).stop();
  } catch (e) {
    e1 = e.message;
  }
  ok(/at_rest_wrong_key/.test(e1), 'B12-003 a wrong key stops the server with a clear message');
  let e2 = '';
  try {
    (await bootWith(dir, {})).stop();
  } catch (e) {
    e2 = e.message;
  }
  ok(/at_rest_key_missing/.test(e2), 'B12-003 a missing key stops the server with a clear message');
  const e3 = (() => {
    try {
      return fs.readdirSync(dir).filter(f => f.endsWith('.tmp')).length;
    } catch {
      return -1;
    }
  })();
  ok(e3 === 0, 'B12-003 no stray temporary file is left behind');
  // 6. a non-encrypted install still works exactly as before and reports itself as unprotected
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-b12-plain-'));
  const p = await bootWith(d2, {});
  const A2 = api(p);
  const a3 = await A2(null, 'POST', '/api/v1/auth/login', { externalId: 'ADM001', password: 'demo123' });
  st = await A2(a3.j.token, 'GET', '/api/v1/b12/rest/status');
  ok(
    !st.j.result.keyConfigured && /NOT PROTECTED/.test(st.j.result.verdict),
    'B12-003 without a key the status says NOT PROTECTED',
  );
  const rw2 = await A2(a3.j.token, 'POST', '/api/v1/b12/rest/rewrite', {});
  ok(rw2.s === 409, 'B12-003 Re-encrypt without a key answers 409 with a hint');
  await p.stop();
}
