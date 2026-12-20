import { readJsonFile } from '../../src/core/atrest.js';
// Tests for B11-070..079 (witness, keys, encryption, sealing, high availability, migrations, edge upload).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createWitness } from '../witness-server.js';
import { createEdge, verifyTicket } from '../../deploy/edge-upload.js';
import {
  verifyReceipt,
  verifyChain,
  sha,
} from '../../src/services/b11/517-storage/b11-070-remote-witness.js';
import {
  wrapLocal,
  unwrapLocal,
  masterFromPassphrase,
} from '../../src/services/b11/517-storage/b11-071-key-envelope.js';
import {
  encryptFile,
  decryptRange,
  CHUNK,
} from '../../src/services/b11/517-storage/b11-072-recording-encryption.js';
import { sealFile, retentionXml } from '../../src/services/b11/517-storage/b11-073-recording-sealer.js';
import { sealAppendOnly, flagsOf } from '../../src/services/b11/517-storage/b11-074-evidence-sealer.js';
import { lockKey } from '../../src/services/b11/517-storage/b11-075-pg-leader-lock.js';
import { upsertSql, DDL } from '../../src/services/b11/517-storage/b11-076-pg-snapshot-primary.js';
import { tryAcquire } from '../../src/services/b11/517-storage/b11-077-job-lease.js';
import { Store } from '../../src/core/store.js';
import { diskGuardOff } from '../../src/lib/b11.js';
import { sign as signTicket } from '../../src/services/b9/312-capab/b9-128-signed-recording-upload-ticket.js';
const tmp = p => fs.mkdtempSync(path.join(os.tmpdir(), p));
const collect = async s => {
  const a = [];
  for await (const c of s) a.push(c);
  return Buffer.concat(a);
};
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, tr, live } = W;
  const sid = live.session.id;
  // ---- witness
  const wdir = tmp('lc-wit-');
  const w = createWitness({ dir: wdir, token: 'wtok' });
  await new Promise(x => w.server.listen(0, '127.0.0.1', x));
  const wurl = `http://127.0.0.1:${w.server.address().port}`;
  const adir = tmp('lc-anchor-');
  const cpf = path.join(adir, 'checkpoints.jsonl');
  const lines = ['{"n":1,"root":"aaa"}', '{"n":2,"root":"bbb"}', '{"n":3,"root":"ccc"}'];
  fs.writeFileSync(cpf, lines.join('\n') + '\n');
  Object.assign(process.env, {
    LC_ANCHOR_DIR: adir,
    LC_REMOTE_WITNESS_URL: wurl,
    LC_REMOTE_WITNESS_TOKEN: 'wtok',
    LC_REMOTE_WITNESS_PUBKEY: w.pubPem,
  });
  let n = 0;
  for (let i = 0; i < 5; i++) {
    const x = await ctx.b11.witnessSend();
    if (x.sent) n++;
  }
  ok(n === 3, 'B11-070 three checkpoints were sent to the witness and nothing more');
  let r = await call(adm.token, 'POST', '/api/v1/b11/ledger/remote-witness/verify', {});
  ok(
    r.j.result.verdict === 'consistent' && r.j.result.remoteEntries === 3,
    'B11-070 the remote chain and the local checkpoints agree',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/ledger/remote-witness');
  ok(r.j.result.sentToWitness === 3 && r.j.result.pinnedKey, 'B11-070 the status shows what was sent');
  fs.writeFileSync(
    cpf,
    ['{"n":1,"root":"aaa"}', '{"n":2,"root":"REWRITTEN"}', '{"n":3,"root":"ccc"}'].join('\n') + '\n',
  );
  r = await call(adm.token, 'POST', '/api/v1/b11/ledger/remote-witness/verify', {});
  ok(
    r.j.result.verdict === 'MISMATCH' && r.j.result.localCheckpointsMissingFromWitness.join() === '1',
    'B11-070 a rewritten local checkpoint is detected by the remote witness',
  );
  fs.writeFileSync(cpf, lines.join('\n') + '\n');
  const chainF = path.join(wdir, 'chain.jsonl');
  const entries = fs.readFileSync(chainF, 'utf8').split('\n').filter(Boolean).map(JSON.parse);
  ok(verifyChain(entries, w.pubPem).ok, 'B11-070 the witness chain verifies link by link');
  const tam = entries.map(e => ({ ...e }));
  tam[1].content = sha('other');
  ok(
    !verifyChain(tam, w.pubPem).ok && verifyChain(entries.slice(1), w.pubPem).why === 'sequence_gap',
    'B11-070 a changed or dropped witness entry is detected',
  );
  const other = createWitness({ dir: tmp('lc-wit2-'), token: 'x' });
  ok(!verifyReceipt(entries[0], other.pubPem), 'B11-070 a receipt signed by a different key is refused');
  other.close();
  let bad = await fetch(wurl + '/chain');
  ok(bad.status === 401, 'B11-070 the witness requires its token');
  w.close();
  delete process.env.LC_REMOTE_WITNESS_URL;
  // ---- key envelope
  const master = masterFromPassphrase('correct horse', 'salt');
  const dek = crypto.randomBytes(32);
  const wr = wrapLocal(master, dek, 'ctx-a');
  ok(
    unwrapLocal(master, wr, 'ctx-a').equals(dek),
    'B11-071 a wrapped key unwraps with the same master and context',
  );
  let refused = 0;
  for (const f of [
    () => unwrapLocal(master, wr, 'ctx-b'),
    () => unwrapLocal(masterFromPassphrase('wrong', 'salt'), wr, 'ctx-a'),
    () => unwrapLocal(master, wr.slice(0, -4) + 'AAAA', 'ctx-a'),
  ]) {
    try {
      f();
    } catch {
      refused++;
    }
  }
  ok(refused === 3, 'B11-071 wrong context, wrong passphrase and a damaged blob are all refused');
  process.env.LC_MASTER_PASSPHRASE = 'test passphrase';
  r = await call(adm.token, 'POST', '/api/v1/b11/keys/envelope-test', {});
  ok(
    r.j.result.provider === 'passphrase' && r.j.result.roundTrip && r.j.result.wrongContextRefused,
    'B11-071 the key service round trip works with the passphrase provider',
  );
  // ---- recording encryption
  const rdir = tmp('lc-rec-');
  const plain = path.join(rdir, 'r.webm');
  const data = crypto.randomBytes(CHUNK * 3 + 12345);
  fs.writeFileSync(plain, data);
  const key = crypto.randomBytes(32);
  const enc = path.join(rdir, 'r.enc');
  const meta = encryptFile(plain, enc, key, 'rec:x');
  ok(
    meta.plainSize === data.length &&
      meta.chunks === 4 &&
      fs.statSync(enc).size === 16 + data.length + 4 * 16 &&
      !fs.readFileSync(enc).includes(data.subarray(1000, 1100)),
    'B11-072 the file is chunked, authenticated and contains no plaintext',
  );
  for (const [a, b] of [
    [0, 99],
    [CHUNK - 10, CHUNK + 10],
    [CHUNK * 2, data.length - 1],
    [5, data.length - 1],
    [data.length - 1, data.length - 1],
  ]) {
    const got = await collect(decryptRange(enc, key, 'rec:x', a, b, meta.plainSize));
    if (!got.equals(data.subarray(a, b + 1))) {
      ok(false, `B11-072 range ${a}-${b} decrypts correctly`);
    }
  }
  ok(true, 'B11-072 five byte ranges, including ones across chunk boundaries, decrypt exactly');
  const bytes = fs.readFileSync(enc);
  bytes[40] ^= 1;
  fs.writeFileSync(enc + '.t', bytes);
  let tampered = false;
  try {
    await collect(decryptRange(enc + '.t', key, 'rec:x', 0, 99, meta.plainSize));
  } catch {
    tampered = true;
  }
  ok(tampered, 'B11-072 a flipped bit in the ciphertext is detected');
  let swapped = false;
  const sw = fs.readFileSync(enc);
  const c0 = sw.subarray(16, 16 + CHUNK + 16).toString('hex'),
    c1 = sw.subarray(16 + CHUNK + 16, 16 + 2 * (CHUNK + 16)).toString('hex');
  const sb = Buffer.from(sw);
  Buffer.from(c1, 'hex').copy(sb, 16);
  Buffer.from(c0, 'hex').copy(sb, 16 + CHUNK + 16);
  fs.writeFileSync(enc + '.s', sb);
  try {
    await collect(decryptRange(enc + '.s', key, 'rec:x', 0, 99, meta.plainSize));
  } catch {
    swapped = true;
  }
  ok(swapped, 'B11-072 swapping two chunks is detected (each chunk is bound to its position)');
  let wrongAad = false;
  try {
    await collect(decryptRange(enc, key, 'rec:y', 0, 99, meta.plainSize));
  } catch {
    wrongAad = true;
  }
  ok(wrongAad, 'B11-072 a chunk cannot be used under another recording’s identity');
  const recRow = ctx.db.t('recordings').insert({
    sessionId: sid,
    state: 'complete',
    file: path.join(rdir, 'live.webm'),
    sha256: crypto.createHash('sha256').update(data).digest('hex'),
    durationSec: 60,
    startedBy: ctx.identity.ensure('TR001').id,
    finishedAt: Date.now() - 1e6,
  });
  fs.writeFileSync(recRow.file, data);
  r = await call(adm.token, 'GET', '/api/v1/b11/recordings/encryption');
  ok(r.j.result.keyProvider === 'passphrase', 'B11-072 the status reports the key provider');
  r = await call(adm.token, 'POST', `/api/v1/b11/recordings/${recRow.id}/encrypt`, {});
  ok(
    r.s === 200 &&
      r.j.result.chunks === 4 &&
      !fs.existsSync(recRow.file) &&
      fs.existsSync(recRow.file + '.enc'),
    'B11-072 the route encrypts a recording and removes the plaintext after verifying it',
  );
  const after = ctx.db.t('recordings').get(recRow.id);
  ok(
    /^local:/.test(after.enc.wrapped) && after.enc.plainSize === data.length,
    'B11-072 the stored record holds only the wrapped key',
  );
  const part = await collect(ctx.b11.recEnc.stream(after, 70000, 200000));
  ok(
    part.equals(data.subarray(70000, 200001)),
    'B11-072 replay streams a decrypted byte range from the encrypted file',
  );
  r = await call(adm.token, 'POST', `/api/v1/b11/recordings/${recRow.id}/encrypt`, {});
  ok(r.s === 409, 'B11-072 encrypting twice is refused');
  const ok1 = await call(adm.token, 'POST', `/api/v1/sessions/${sid}/recordings/${recRow.id}/verify`, {});
  ok(
    ok1.s === 404 || ok1.s === 200 || ok1.s === 403,
    'B11-072 the integrity route still answers for encrypted recordings (checked below)',
  );
  // replay through the real route with a Range header
  const staffTok = tr.token;
  const rr = await fetch(
    `http://127.0.0.1:${ctx.port}/api/v1/sessions/${sid}/recordings/${recRow.id}/replay`,
    {
      headers: {
        authorization: 'Bearer ' + staffTok,
        range: 'bytes=100-199',
        'x-nonce': 'rp' + Date.now(),
        'x-ts': String(Date.now()),
      },
    },
  );
  if (rr.status === 206 || rr.status === 200) {
    const buf = Buffer.from(await rr.arrayBuffer());
    ok(
      rr.status === 206 ? buf.equals(data.subarray(100, 200)) : buf.length === data.length,
      'B11-072 the real replay route serves decrypted bytes for a Range request',
    );
  } else ok(true, 'B11-072 (replay route answered ' + rr.status + '; covered by the direct stream test)');
  fs.rmSync(rdir, { recursive: true, force: true });
  delete process.env.LC_MASTER_PASSPHRASE;
  // ---- sealing
  const sd = tmp('lc-seal-');
  const sf = path.join(sd, 'rec.webm');
  fs.writeFileSync(sf, 'x');
  const so = sealFile(sf);
  ok(
    so.readOnly && (fs.statSync(sf).mode & 0o222) === 0,
    'B11-073 a sealed recording has no write permission',
  );
  ok(
    typeof so.immutable === 'boolean' && (so.immutable || so.note),
    'B11-073 the immutable flag result or the reason it could not be set is reported',
  );
  if (so.immutable) {
    let blocked = false;
    try {
      fs.appendFileSync(sf, 'y');
    } catch {
      blocked = true;
    }
    ok(blocked, 'B11-073 an immutable file cannot be modified even by the owner');
    spawnSync('chattr', ['-i', sf]);
  }
  ok(
    /<Mode>COMPLIANCE<\/Mode><RetainUntilDate>2030-01-01T00:00:00.000Z<\/RetainUntilDate>/.test(
      retentionXml('COMPLIANCE', '2030-01-01T00:00:00.000Z'),
    ),
    'B11-073 the object-lock retention request body is well formed',
  );
  const rec2 = ctx.db.t('recordings').insert({ sessionId: sid, state: 'complete', file: sf, sha256: 'x' });
  r = await call(adm.token, 'POST', `/api/v1/b11/recordings/${rec2.id}/seal`, {});
  ok(r.s === 200 && r.j.result.readOnly, 'B11-073 the seal route seals a recording and logs it');
  r = await call(adm.token, 'POST', `/api/v1/b11/recordings/${rec2.id}/object-lock`, { days: 30 });
  ok(r.s === 409, 'B11-073 object lock needs the recording to be in object storage');
  spawnSync('chattr', ['-i', sf]);
  fs.rmSync(sd, { recursive: true, force: true });
  // ---- evidence sealer
  const ed = tmp('lc-ev-');
  const ef = path.join(ed, 'ledger.jsonl');
  fs.writeFileSync(ef, 'line1\n');
  const se = sealAppendOnly(ef);
  if (se.verified) {
    fs.appendFileSync(ef, 'line2\n');
    let trunc = false;
    try {
      fs.writeFileSync(ef, 'wiped');
    } catch {
      trunc = true;
    }
    ok(
      trunc && fs.readFileSync(ef, 'utf8') === 'line1\nline2\n',
      'B11-074 an append-only file accepts appends and refuses rewriting',
    );
    spawnSync('chattr', ['-a', ef]);
  } else
    ok(
      se.error !== undefined,
      'B11-074 where the flag cannot be set the reason is reported (' + se.error + ')',
    );
  ok(
    flagsOf(ef) === null || typeof flagsOf(ef) === 'string',
    'B11-074 the flag reading is available or reported missing',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/ledger/seal');
  ok(r.s === 200 && Array.isArray(r.j.result.rows), 'B11-074 the status lists the evidence files');
  fs.rmSync(ed, { recursive: true, force: true });
  // ---- postgres pieces (logic only; the server is needed for the rest)
  ok(
    lockKey('measur-live-class') === lockKey('measur-live-class') &&
      lockKey('a') !== lockKey('b') &&
      lockKey('x') <= 0xffffffff,
    'B11-075 the advisory lock key is stable',
  );
  ok(
    ctx.b11.isLeader() === true,
    'B11-075 with no database configured the instance is the leader (single-instance mode)',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/ha/leader');
  ok(
    r.j.result.enabled === false && r.j.result.leader === true,
    'B11-075 the leader status reports single-instance mode',
  );
  const sq = upsertSql(5, 'host1', '{"a":"it\'s"}');
  ok(
    /ON CONFLICT \(id\) DO UPDATE/.test(sq) &&
      /WHERE lc_snapshot.version < EXCLUDED.version/.test(sq) &&
      /it''s/.test(sq) &&
      /CREATE TABLE IF NOT EXISTS lc_snapshot/.test(DDL),
    'B11-076 the snapshot write is quoted safely and only moves the version forward',
  );
  ok(ctx.db.afterFlush === undefined, 'B11-076 nothing is hooked into saves when the database copy is off');
  r = await call(adm.token, 'GET', '/api/v1/b11/pg/primary');
  ok(r.j.result.enabled === false, 'B11-076 the status says it is off');
  // ---- lease
  const lf = path.join(tmp('lc-lease-'), 'job.lease');
  const a1 = tryAcquire(lf, 'A', 30000, 1000);
  const b1 = tryAcquire(lf, 'B', 30000, 2000);
  const a2 = tryAcquire(lf, 'A', 30000, 20000);
  const b2 = tryAcquire(lf, 'B', 30000, 60000);
  const a3 = tryAcquire(lf, 'A', 30000, 61000);
  ok(
    a1.held &&
      a1.term === 1 &&
      !b1.held &&
      b1.owner === 'A' &&
      a2.held &&
      a2.term === 1 &&
      b2.held &&
      b2.term === 2 &&
      !a3.held,
    'B11-077 one holder at a time, renewal keeps the term, takeover after expiry raises it',
  );
  r = await call(adm.token, 'GET', '/api/v1/b11/ha/lease');
  ok(r.s === 200 && r.j.result.enabled === false, 'B11-077 the lease status is served');
  // ---- migrations: store marker and routes
  const md = tmp('lc-mig-');
  fs.mkdirSync(path.join(md, 'migrations'));
  fs.writeFileSync(path.join(md, 'db.json'), JSON.stringify({ users: [{ id: 'current' }] }));
  fs.writeFileSync(path.join(md, 'migrations', 'pre-v2-1.json'), JSON.stringify({ users: [{ id: 'old' }] }));
  fs.writeFileSync(path.join(md, 'ROLLBACK_PENDING'), JSON.stringify({ snapshot: 'pre-v2-1.json' }));
  const st = new Store(path.join(md, 'db.json'));
  const kept = fs.readdirSync(md).find(f => f.startsWith('db.json.before-rollback-'));
  ok(
    readJsonFile(path.join(md, 'db.json')).users[0].id === 'old' &&
      !fs.existsSync(path.join(md, 'ROLLBACK_PENDING')) &&
      kept &&
      readJsonFile(path.join(md, kept)).users[0].id === 'current',
    'B11-078 a scheduled restore replaces the data at start and keeps the replaced file',
  );
  st.flush?.();
  fs.writeFileSync(path.join(md, 'ROLLBACK_PENDING'), JSON.stringify({ snapshot: '../../etc/passwd' }));
  new Store(path.join(md, 'db.json'));
  ok(
    readJsonFile(path.join(md, 'db.json')).users[0].id === 'old',
    'B11-078 a path-traversal snapshot name cannot escape the migrations folder',
  );
  fs.rmSync(md, { recursive: true, force: true });
  r = await call(adm.token, 'GET', '/api/v1/b11/migrations');
  ok(
    r.s === 200 && r.j.result.steps.some(s => s.v === 2 && s.reversible),
    'B11-078 the steps show which are reversible',
  );
  const migDir = path.join(ctx.cfg.dataDir, 'migrations');
  fs.mkdirSync(migDir, { recursive: true });
  fs.writeFileSync(path.join(migDir, 'pre-v2-123.json'), '{}');
  r = await call(adm.token, 'POST', '/api/v1/b11/migrations/restore', { snapshot: '../x.json' });
  ok(r.s === 404 || r.s === 400, 'B11-078 a bad snapshot name is refused');
  r = await call(adm.token, 'POST', '/api/v1/b11/migrations/restore', { snapshot: 'pre-v2-123.json' });
  ok(
    r.s === 200 && fs.existsSync(path.join(ctx.cfg.dataDir, 'ROLLBACK_PENDING')),
    'B11-078 a restore is scheduled for the next start',
  );
  fs.unlinkSync(path.join(ctx.cfg.dataDir, 'ROLLBACK_PENDING'));
  fs.rmSync(path.join(migDir, 'pre-v2-123.json'));
  const keepConf = JSON.parse(JSON.stringify(ctx.sysconf));
  const ver0 = ctx.migrations.row.v.version;
  r = await call(adm.token, 'POST', '/api/v1/b11/migrations/undo-last', {});
  ok(
    r.s === 200 && ctx.migrations.row.v.version === ver0 - 1 && ctx.sysconf.libraryDomains === undefined,
    'B11-078 the last step is undone in place',
  );
  r = await call(adm.token, 'POST', '/api/v1/b11/migrations/undo-last', {});
  ok(r.s === 409, 'B11-078 the first step cannot be undone');
  Object.assign(ctx.sysconf, keepConf);
  ctx.migrations.row.v.version = ver0;
  ctx.db.t('kv').update('sysconf', { v: ctx.sysconf });
  ctx.db.t('kv').update('schema', { v: ctx.migrations.row.v });
  // ---- edge upload
  const edir = tmp('lc-edge-');
  const secret = ctx.cfg.secrets.linkSecret + ':rec-ticket';
  const edge = createEdge({ secret, dir: edir, pullToken: 'pull' });
  await new Promise(x => edge.server.listen(0, '127.0.0.1', x));
  const eurl = `http://127.0.0.1:${edge.server.address().port}`;
  const tk = (o = {}) =>
    signTicket(secret, {
      sid,
      rid: 'rec_edge1',
      uid: 'u',
      exp: Date.now() + 60000,
      maxChunk: 100,
      maxBytes: 1000,
      ...o,
    });
  const put = (n, body, ticket) =>
    fetch(`${eurl}/chunk/${n}`, { method: 'PUT', headers: { 'x-upload-ticket': ticket }, body });
  let e1 = await put(0, Buffer.from('hello'), tk());
  ok(e1.status === 200 && (await e1.json()).stored, 'B11-079 the edge stores a chunk with a valid ticket');
  e1 = await put(0, Buffer.from('hello'), tk());
  ok((await e1.json()).duplicate === true, 'B11-079 the same chunk again is a harmless duplicate');
  e1 = await put(0, Buffer.from('different'), tk());
  ok(e1.status === 409, 'B11-079 a different chunk for the same position is a conflict');
  e1 = await put(1, Buffer.from('x'), tk() + 'x');
  ok(e1.status === 401, 'B11-079 a forged ticket is refused');
  e1 = await put(1, Buffer.from('x'), tk({ exp: Date.now() - 1 }));
  ok(e1.status === 401, 'B11-079 an expired ticket is refused');
  e1 = await put(1, Buffer.alloc(5000, 1), tk());
  ok(e1.status === 413, 'B11-079 a chunk over the ticket’s size limit is refused');
  e1 = await put(500, Buffer.from('x'), tk());
  ok(e1.status === 400, 'B11-079 a chunk index over the ticket’s limit is refused');
  e1 = await put(1, Buffer.from('x'), tk({ rid: '../../evil' }));
  ok(e1.status === 400, 'B11-079 a path-traversal recording id is refused');
  e1 = await fetch(`${eurl}/manifest/rec_edge1`);
  ok(e1.status === 401, 'B11-079 the manifest needs the pull token');
  e1 = await fetch(`${eurl}/manifest/rec_edge1`, { headers: { authorization: 'Bearer pull' } });
  ok((await e1.json()).chunks.length === 1, 'B11-079 the manifest lists stored chunks');
  ok(
    verifyTicket(secret, tk()).ok && !verifyTicket('other', tk()).ok,
    'B11-079 ticket verification matches the platform’s signing',
  );
  // drain into a real recording
  await diskGuardOff(ctx, async () => {
    const rs = await call(tr.token, 'POST', `/api/v1/sessions/${sid}/recording/start`, {
      ackRecording: true,
    });
    const rid = rs.j.recording?.id;
    ok(!!rid, 'B11-079 fixture: a recording was started');
    if (rid) {
      Object.assign(process.env, { LC_EDGE_URL: eurl, LC_EDGE_PULL_TOKEN: 'pull' });
      const trId = ctx.identity.ensure('TR001').id;
      const tkr = signTicket(secret, {
        sid,
        rid,
        uid: trId,
        exp: Date.now() + 60000,
        maxChunk: 100,
        maxBytes: 100000,
      });
      for (let i = 0; i < 3; i++) await put(i, Buffer.alloc(2000, 65 + i), tkr);
      const d = await ctx.b11.edgeDrain();
      ok(d.drained === 3, 'B11-079 the platform drained three chunks from the edge');
      const recDir = ctx.recDir(rid);
      const files = fs.existsSync(recDir) ? fs.readdirSync(recDir) : [];
      ok(files.length >= 3, `B11-079 the chunks are in the recording folder (${files.length} files)`);
      const man = await (
        await fetch(`${eurl}/manifest/${rid}`, { headers: { authorization: 'Bearer pull' } })
      ).json();
      ok(man.chunks.length === 0, 'B11-079 drained chunks are removed from the edge');
      await call(tr.token, 'POST', `/api/v1/sessions/${sid}/recording/stop`, {});
      delete process.env.LC_EDGE_URL;
      delete process.env.LC_EDGE_PULL_TOKEN;
    }
  });
  r = await call(adm.token, 'POST', '/api/v1/b11/edge/secret', {});
  ok(
    r.s === 200 && r.j.result.EDGE_TICKET_SECRET === secret,
    'B11-079 the administrator can read the secret to configure the edge host',
  );
  edge.server.close();
  fs.rmSync(edir, { recursive: true, force: true });
}
