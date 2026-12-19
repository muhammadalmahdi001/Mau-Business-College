// Standalone audit service (B12-006, LC-316/LC-544): a separate process that owns the checkpoint SIGNING KEY. It only READS the ledger, verifies the whole hash chain incrementally, signs a checkpoint of the tip with its own Ed25519 key, appends it to the anchor file and optionally posts it to a witness. The application process never holds this key, so a compromised application cannot forge a checkpoint.
// Usage: node tools/audit-service.js --ledger <dir with ledger.jsonl> --anchor <dir> --keys <dir> --out <status dir> [--interval 30000] [--once] [--witness http://host:port/witness]
// Exit code with --once: 0 = chain valid and checkpoint written, 2 = chain broken (nothing is signed), 3 = bad arguments.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i < 0
    ? d
    : process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
      ? process.argv[i + 1]
      : true;
};
const ledgerDir = arg('ledger'),
  anchorDir = arg('anchor'),
  keysDir = arg('keys'),
  outDir = arg('out', anchorDir),
  interval = +arg('interval', 30000),
  once = !!arg('once', false),
  witness = arg('witness', '');
if (!ledgerDir || !anchorDir || !keysDir) {
  console.error(
    'usage: audit-service --ledger <dir> --anchor <dir> --keys <dir> [--out <dir>] [--interval ms] [--once] [--witness url]',
  );
  process.exit(3);
}
for (const d of [anchorDir, keysDir, outDir]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });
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
const regFile = path.join(keysDir, 'registry.json');
const reg = fs.existsSync(regFile) ? JSON.parse(fs.readFileSync(regFile, 'utf8')) : { keys: [] };
if (!reg.keys.some(k => !k.retiredAt)) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const id = 'audsvc-' + crypto.randomBytes(5).toString('hex');
  fs.writeFileSync(path.join(keysDir, id + '.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }), {
    mode: 0o600,
  });
  reg.keys.forEach(k => {
    k.retiredAt = k.retiredAt || Date.now();
  });
  reg.keys.push({
    id,
    publicPem: publicKey.export({ type: 'spki', format: 'pem' }),
    createdAt: Date.now(),
    retiredAt: null,
    owner: 'audit-service',
  });
  fs.writeFileSync(regFile, JSON.stringify(reg));
}
const ledgerFile = path.join(ledgerDir, 'ledger.jsonl'),
  cpFile = path.join(anchorDir, 'checkpoints.jsonl');
const statusFile = path.join(outDir, 'status.json');
let offset = 0,
  prev = '0'.repeat(64),
  seq = 0,
  signedSeq = 0,
  broken = null;
try {
  const last = fs
    .readFileSync(cpFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map(l => JSON.parse(l))
    .filter(c => c.signer === 'audit-service')
    .pop();
  signedSeq = last?.seq || 0;
} catch {}
function scan() {
  if (!fs.existsSync(ledgerFile)) return;
  const size = fs.statSync(ledgerFile).size;
  if (size < offset) {
    broken = { at: seq, why: 'ledger file shrank' };
    return;
  }
  const fd = fs.openSync(ledgerFile, 'r');
  const buf = Buffer.alloc(size - offset);
  fs.readSync(fd, buf, 0, buf.length, offset);
  fs.closeSync(fd);
  const txt = buf.toString('utf8');
  const cut = txt.lastIndexOf('\n') + 1; // only complete lines
  for (const line of txt.slice(0, cut).split('\n').filter(Boolean)) {
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      broken = { at: seq + 1, why: 'unparseable line' };
      return;
    }
    const { hash, ...r } = e;
    if (e.seq !== seq + 1) {
      broken = { at: e.seq, why: 'sequence gap' };
      return;
    }
    if (e.prevHash !== prev) {
      broken = { at: e.seq, why: 'chain broken' };
      return;
    }
    if (crypto.createHash('sha256').update(canon(r)).digest('hex') !== hash) {
      broken = { at: e.seq, why: 'event altered' };
      return;
    }
    prev = hash;
    seq = e.seq;
  }
  offset += Buffer.byteLength(txt.slice(0, cut));
}
async function tick() {
  scan();
  const st = {
    pid: process.pid,
    checkedAt: Date.now(),
    verifiedSeq: seq,
    tipHash: prev,
    signedSeq,
    state: broken ? 'TAMPERED' : 'ok',
    broken,
    keyId: reg.keys.find(k => !k.retiredAt).id,
    witness: witness ? { url: witness, lastOk: null } : null,
  };
  if (!broken && seq > signedSeq) {
    const k = reg.keys.find(x => !x.retiredAt);
    const body = {
      seq,
      hash: prev,
      ts: Date.now(),
      keyId: k.id,
      reason: 'audit-service',
      signer: 'audit-service',
    };
    const sig = crypto.sign(
      null,
      Buffer.from(canon(body)),
      crypto.createPrivateKey(fs.readFileSync(path.join(keysDir, k.id + '.pem'))),
    );
    const cp = { ...body, sig: sig.toString('base64') };
    fs.appendFileSync(cpFile, JSON.stringify(cp) + '\n');
    signedSeq = seq;
    st.signedSeq = seq;
    st.lastCheckpoint = cp;
    if (witness) {
      try {
        const r = await fetch(witness, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(cp),
          signal: AbortSignal.timeout(5000),
        });
        st.witness.lastOk = r.ok;
        st.witness.status = r.status;
      } catch (e) {
        st.witness.lastOk = false;
        st.witness.error = e.message;
      }
    }
  }
  fs.writeFileSync(statusFile + '.tmp', JSON.stringify(st));
  fs.renameSync(statusFile + '.tmp', statusFile);
  return st;
}
if (once) {
  const st = await tick();
  console.log(
    JSON.stringify({
      state: st.state,
      verifiedSeq: st.verifiedSeq,
      signedSeq: st.signedSeq,
      broken: st.broken,
    }),
  );
  process.exit(broken ? 2 : 0);
}
console.log('audit-service up: ledger', ledgerFile, 'interval', interval, 'ms');
await tick();
setInterval(() => tick().catch(e => console.error('audit-service tick failed', e.message)), interval);
process.on('SIGTERM', () => process.exit(0));
