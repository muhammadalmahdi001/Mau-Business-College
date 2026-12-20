// Separate web UI host (B12-005, LC-535): serves the frontend files and forwards /api (including event streams) to the API process, so the UI and the API can be deployed, scaled and restarted independently.
// Usage: node tools/static-host.js --port 8080 --api http://127.0.0.1:3000 --dir frontend [--key-file data/internal.key]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i < 0 ? d : process.argv[i + 1];
};
const port = +arg('port', 8080),
  api = new URL(arg('api', 'http://127.0.0.1:3000')),
  root = path.resolve(arg('dir', 'frontend'));
const kf = arg('key-file');
const key =
  process.env.LC_INTERNAL_KEY || (kf && fs.existsSync(kf) ? fs.readFileSync(kf, 'utf8').trim() : null);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};
const srv = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/ws')) {
    const up = http.request(
      {
        host: api.hostname,
        port: api.port,
        path: req.url,
        method: req.method,
        headers: { ...req.headers, host: api.host, 'x-forwarded-for': req.socket.remoteAddress },
      },
      r => {
        res.writeHead(r.statusCode, r.headers);
        r.pipe(res);
      },
    );
    up.on('error', e => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'api_unreachable', detail: e.code }));
    });
    res.on('close', () => up.destroy());
    req.pipe(up);
    return;
  }
  let p = path.normalize(
    path.join(root, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)),
  );
  if (!p.startsWith(root)) {
    res.writeHead(403);
    return res.end();
  }
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(root, 'index.html');
  res.writeHead(200, {
    'content-type': MIME[path.extname(p)] || 'application/octet-stream',
    'cache-control': p.endsWith('index.html') ? 'no-cache' : 'public, max-age=300',
    'x-content-type-options': 'nosniff',
  });
  fs.createReadStream(p).pipe(res);
});
srv.listen(port, () => {
  console.log('static-host: http://localhost:' + port + ' -> API ' + api.origin);
});
if (key) {
  const beat = () =>
    fetch(api.origin + '/api/v1/b12/internal/heartbeat', {
      method: 'POST',
      headers: { 'x-internal-key': key, 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'static-host',
        pid: process.pid,
        startedAt: Date.now() - process.uptime() * 1000,
        info: 'port=' + port,
      }),
    }).catch(() => {});
  beat();
  setInterval(beat, 15000).unref();
}
process.on('SIGTERM', () => {
  srv.close();
  process.exit(0);
});
