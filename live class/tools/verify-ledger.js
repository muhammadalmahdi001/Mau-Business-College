// Offline, standalone ledger verifier. Needs only the ledger, anchor checkpoints and PUBLIC keys (keys/registry.json). No server code.
// Usage: node tools/verify-ledger.js <dataDir> [extra registry.json files with public keys]
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const dir = process.argv[2] || 'data';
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
const rd = f =>
  fs.existsSync(f)
    ? fs
        .readFileSync(f, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map(l => JSON.parse(l))
    : [];
const evs = rd(path.join(dir, 'ledger', 'ledger.jsonl')),
  cps = rd(path.join(dir, 'anchor', 'checkpoints.jsonl'));
const regFiles = [path.join(dir, 'keys', 'registry.json'), ...process.argv.slice(3)].filter(f =>
  fs.existsSync(f),
);
const reg = { keys: regFiles.flatMap(f => JSON.parse(fs.readFileSync(f, 'utf8')).keys) };
const bad = [];
let prev = '0'.repeat(64);
evs.forEach((e, i) => {
  if (e.seq !== i + 1) bad.push('sequence gap at ' + (i + 1));
  if (e.prevHash !== prev) bad.push('broken chain at seq ' + e.seq);
  const { hash, ...r } = e;
  if (crypto.createHash('sha256').update(canon(r)).digest('hex') !== hash)
    bad.push('altered event seq ' + e.seq);
  prev = e.hash;
});
for (const cp of cps) {
  const { sig, ...b } = cp;
  const k = reg.keys.find(x => x.id === cp.keyId);
  if (
    !k ||
    !crypto.verify(
      null,
      Buffer.from(canon(b)),
      crypto.createPublicKey(k.publicPem),
      Buffer.from(sig, 'base64'),
    )
  )
    bad.push('bad checkpoint signature seq ' + cp.seq);
  else if (evs[cp.seq - 1]?.hash !== cp.hash) bad.push('checkpoint mismatch seq ' + cp.seq);
}
console.log(
  bad.length
    ? 'FAILED\n' + bad.join('\n')
    : `OK: ${evs.length} events, ${cps.length} signed checkpoints verified`,
);
process.exit(bad.length ? 1 : 0);
