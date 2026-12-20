#!/usr/bin/env node
// Independent witness for the ledger checkpoints (batch 11). Run it on a DIFFERENT machine, controlled by a different person, with:
//   WITNESS_DIR=/var/lib/witness WITNESS_TOKEN=<shared secret> node witness-server.js
// POST /submit stores the submitted checkpoint in an append-only hash chain and returns a receipt signed with the witness's own Ed25519 key.
// GET /chain returns the chain; GET /pubkey returns the public key to pin in the platform (LC_REMOTE_WITNESS_PUBKEY).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
export function createWitness({ dir, token }) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const keyFile = path.join(dir, 'witness-key.pem'),
    chainFile = path.join(dir, 'chain.jsonl');
  let priv, pub;
  if (fs.existsSync(keyFile)) {
    priv = crypto.createPrivateKey(fs.readFileSync(keyFile));
    pub = crypto.createPublicKey(priv);
  } else {
    const k = crypto.generateKeyPairSync('ed25519');
    priv = k.privateKey;
    pub = k.publicKey;
    fs.writeFileSync(keyFile, priv.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  }
  const pubPem = pub.export({ type: 'spki', format: 'pem' });
  let last = { seq: 0, chain: '0'.repeat(64) };
  if (fs.existsSync(chainFile)) {
    const ls = fs.readFileSync(chainFile, 'utf8').split('\n').filter(Boolean);
    if (ls.length) last = JSON.parse(ls[ls.length - 1]);
  }
  const fd = fs.openSync(chainFile, 'a', 0o600);
  const sha = s => crypto.createHash('sha256').update(s).digest('hex');
  const server = http.createServer((req, res) => {
    const send = (c, o) => {
      res.writeHead(c, { 'content-type': 'application/json' });
      res.end(JSON.stringify(o));
    };
    if (req.method === 'GET' && req.url === '/pubkey') return send(200, { pem: pubPem });
    if (req.headers.authorization !== 'Bearer ' + token) return send(401, { error: 'unauthorized' });
    if (req.method === 'GET' && req.url === '/chain')
      return send(200, {
        entries: fs
          .readFileSync(chainFile, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map(l => JSON.parse(l)),
      });
    if (req.method === 'POST' && req.url === '/submit') {
      let b = '';
      req.on('data', d => {
        b += d;
        if (b.length > 100000) req.destroy();
      });
      return req.on('end', () => {
        let j;
        try {
          j = JSON.parse(b);
        } catch {
          return send(400, { error: 'bad_json' });
        }
        if (typeof j.checkpoint !== 'string' || j.checkpoint.length > 5000)
          return send(400, { error: 'bad_checkpoint' });
        const seq = last.seq + 1,
          ts = Date.now(),
          content = sha(j.checkpoint);
        const chain = sha(last.chain + ':' + seq + ':' + content + ':' + ts);
        const entry = { seq, ts, content, chain };
        const receipt = {
          ...entry,
          signature: crypto.sign(null, Buffer.from(JSON.stringify(entry)), priv).toString('base64'),
        };
        fs.writeSync(
          fd,
          JSON.stringify({ ...entry, signature: receipt.signature, checkpoint: j.checkpoint }) + '\n',
        );
        fs.fsyncSync(fd);
        last = { seq, chain };
        send(200, { receipt });
      });
    }
    send(404, { error: 'not_found' });
  });
  return {
    server,
    pubPem,
    close: () => {
      server.close();
      try {
        fs.closeSync(fd);
      } catch {}
    },
  };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const w = createWitness({
    dir: process.env.WITNESS_DIR || './witness-data',
    token:
      process.env.WITNESS_TOKEN ||
      (() => {
        throw new Error('set WITNESS_TOKEN');
      })(),
  });
  w.server.listen(+(process.env.PORT || 8443), process.env.HOST || '0.0.0.0', () =>
    console.log('witness listening; public key:\n' + w.pubPem),
  );
}
