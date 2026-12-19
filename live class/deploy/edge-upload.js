#!/usr/bin/env node
// Edge upload receiver (batch 11, B11-079): a separate small server that accepts recording chunks from browsers using the platform's signed, expiring tickets, so heavy uploads never touch the class server.
//   EDGE_TICKET_SECRET=<value from the admin screen> EDGE_DIR=/srv/edge EDGE_PULL_TOKEN=<long random> PORT=8450 node edge-upload.js
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
export function verifyTicket(secret, t) {
  const [body, mac] = String(t || '').split('.');
  if (!body || !mac) return { ok: false, why: 'malformed' };
  const want = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  const a = Buffer.from(mac),
    b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return { ok: false, why: 'bad_signature' };
  let o;
  try {
    o = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
  } catch {
    return { ok: false, why: 'malformed' };
  }
  if (!(o.exp > Date.now())) return { ok: false, why: 'expired' };
  return { ok: true, o };
}
export function createEdge({ secret, dir, pullToken, allowOrigin = '' }) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const safe = s => /^[A-Za-z0-9_-]{3,64}$/.test(s);
  const server = http.createServer((req, res) => {
    const send = (c, o, h = {}) => {
      res.writeHead(c, {
        'content-type': 'application/json',
        ...(allowOrigin
          ? {
              'access-control-allow-origin': allowOrigin,
              'access-control-allow-headers': 'x-upload-ticket,content-type',
              'access-control-allow-methods': 'PUT,OPTIONS',
            }
          : {}),
        ...h,
      });
      res.end(JSON.stringify(o));
    };
    if (req.method === 'OPTIONS') return send(204, {});
    const u = new URL(req.url, 'http://x');
    let m;
    if (req.method === 'PUT' && (m = /^\/chunk\/(\d{1,6})$/.exec(u.pathname))) {
      const v = verifyTicket(secret, req.headers['x-upload-ticket']);
      if (!v.ok) return send(401, { error: 'ticket_' + v.why });
      const o = v.o,
        n = +m[1];
      if (!safe(o.rid) || n > o.maxChunk) return send(400, { error: 'bad_chunk_index' });
      const chunks = [];
      let size = 0;
      req.on('data', d => {
        size += d.length;
        if (size > o.maxBytes) {
          send(413, { error: 'chunk_too_large' });
          req.destroy();
        } else chunks.push(d);
      });
      return req.on('end', () => {
        if (!size) return send(400, { error: 'empty_chunk' });
        const body = Buffer.concat(chunks);
        const d = path.join(dir, o.rid);
        fs.mkdirSync(d, { recursive: true, mode: 0o700 });
        const f = path.join(d, String(n).padStart(6, '0') + '.part');
        const sha = crypto.createHash('sha256').update(body).digest('hex');
        if (fs.existsSync(f)) {
          const same = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') === sha;
          return same ? send(200, { duplicate: true, sha256: sha }) : send(409, { error: 'chunk_conflict' });
        }
        fs.writeFileSync(f + '.tmp', body, { mode: 0o600 });
        fs.renameSync(f + '.tmp', f);
        fs.writeFileSync(path.join(d, 'sid'), String(o.sid));
        send(200, { stored: true, sha256: sha, bytes: size });
      });
    }
    if (req.headers.authorization !== 'Bearer ' + pullToken) return send(401, { error: 'unauthorized' });
    if (req.method === 'GET' && (m = /^\/manifest\/([A-Za-z0-9_-]{3,64})$/.exec(u.pathname))) {
      const d = path.join(dir, m[1]);
      if (!fs.existsSync(d)) return send(200, { chunks: [] });
      return send(200, {
        chunks: fs
          .readdirSync(d)
          .filter(x => x.endsWith('.part'))
          .sort()
          .map(x => ({ n: +x.slice(0, 6), bytes: fs.statSync(path.join(d, x)).size })),
      });
    }
    if (req.method === 'GET' && (m = /^\/chunk\/([A-Za-z0-9_-]{3,64})\/(\d{1,6})$/.exec(u.pathname))) {
      const f = path.join(dir, m[1], String(+m[2]).padStart(6, '0') + '.part');
      if (!fs.existsSync(f)) return send(404, { error: 'no_chunk' });
      res.writeHead(200, { 'content-type': 'application/octet-stream' });
      return fs.createReadStream(f).pipe(res);
    }
    if (req.method === 'DELETE' && (m = /^\/recording\/([A-Za-z0-9_-]{3,64})$/.exec(u.pathname))) {
      fs.rmSync(path.join(dir, m[1]), { recursive: true, force: true });
      return send(200, { removed: true });
    }
    send(404, { error: 'not_found' });
  });
  return { server };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const need = k =>
    process.env[k] ||
    (() => {
      throw new Error('set ' + k);
    })();
  const e = createEdge({
    secret: need('EDGE_TICKET_SECRET'),
    dir: process.env.EDGE_DIR || './edge-data',
    pullToken: need('EDGE_PULL_TOKEN'),
    allowOrigin: process.env.EDGE_ALLOW_ORIGIN || '',
  });
  e.server.listen(+(process.env.PORT || 8450), process.env.HOST || '0.0.0.0', () =>
    console.log('edge upload receiver listening'),
  );
}
