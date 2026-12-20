import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { HttpError, uid } from './util.js';
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.pdf': 'application/pdf',
  '.vtt': 'text/vtt; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};
export function createApp(ctx) {
  const routes = [];
  ctx.routeTable = routes;
  ctx.hooks = { before: [], around: [] };
  ctx.secHeaders = {};
  ctx.metrics = { requests: 0, errors: 0, byStatus: {} };
  ctx.route = (method, p, opts, handler) => {
    if (typeof opts === 'function') {
      handler = opts;
      opts = {};
    }
    const keys = [];
    const re = new RegExp(
      '^' +
        p.replace(/:([a-zA-Z]+)/g, (_, k) => {
          keys.push(k);
          return '([^/]+)';
        }) +
        '/?$',
    );
    routes.push({ method, p, re, keys, opts, handler });
  };
  const send = (res, status, body, headers = {}) => {
    const buf = Buffer.isBuffer(body)
      ? body
      : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    res.writeHead(status, {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...ctx.secHeaders,
      ...headers,
      'content-length': buf.length,
    });
    res.end(buf);
  };
  const readBody = (req, limit) =>
    new Promise((ok, no) => {
      const chunks = [];
      let n = 0;
      req.on('data', c => {
        n += c.length;
        if (n > limit) {
          no(new HttpError(413, 'payload too large'));
          req.destroy();
        } else chunks.push(c);
      });
      req.on('end', () => ok(Buffer.concat(chunks)));
      req.on('error', no);
    });
  async function api(req, res, url) {
    const route = routes.find(rt => rt.method === req.method && rt.re.test(url.pathname));
    if (!route) throw new HttpError(404, 'not_found');
    const m = url.pathname.match(route.re);
    const params = {};
    route.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
    const r = {
      method: req.method,
      path: url.pathname,
      params,
      query: Object.fromEntries(url.searchParams),
      headers: req.headers,
      res,
      req,
      correlationId: req.headers['x-correlation-id'] || uid('cor'),
      ip: req.socket.remoteAddress,
      ctx,
      body: {},
      route,
    };
    for (const h of ctx.hooks.before) await h(r, route);
    if (!route.opts.public) {
      r.user = ctx.auth.authenticate(r);
    }
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      const buf = await readBody(req, route.opts.maxBytes || 1_000_000);
      if (route.opts.raw) r.raw = buf;
      else if (buf.length) {
        try {
          r.body = JSON.parse(buf.toString('utf8'));
        } catch {
          throw new HttpError(400, 'invalid json');
        }
      }
    }
    if (r.params.sid) {
      r.session = ctx.db.t('sessions').get(r.params.sid);
      if (!r.session) throw new HttpError(404, 'session_not_found');
      r.cls = ctx.db.t('classes').get(r.session.classId);
      if (r.user) {
        r.access = ctx.authz.resolve(r.user, r.session, r.cls);
        r.member = ctx.seats.activeMember(r.session.id, r.user.id);
      }
    }
    if (!route.opts.public) ctx.rbac.require(r, route.opts.need || 'any', route.opts.roles);
    const run = async () => route.handler(r);
    let i = -1;
    const next = async () => {
      i++;
      return i < ctx.hooks.around.length ? ctx.hooks.around[i](r, route, next) : run();
    };
    const out = await next();
    if (route.opts.stream || res.writableEnded || res.headersSent) return;
    if (out && out.__raw) return send(res, out.__raw.status || 200, out.__raw.body, out.__raw.headers);
    send(res, route.opts.status || 200, out ?? { ok: true });
  }
  const root = path.resolve(ctx.cfg.frontendDir);
  function serveStatic(req, res, url) {
    let p = url.pathname === '/' ? '/index.html' : url.pathname;
    const f = path.join(root, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory())
      return send(res, 404, 'not found', { 'content-type': 'text/plain' });
    send(res, 200, fs.readFileSync(f), {
      'content-type': MIME[path.extname(f)] || 'application/octet-stream',
      'cache-control': 'no-cache',
    });
  }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    ctx.metrics.requests++;
    try {
      if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else serveStatic(req, res, url);
    } catch (e) {
      const status = e.status || 500;
      ctx.metrics.errors += status >= 500 ? 1 : 0;
      ctx.metrics.byStatus[status] = (ctx.metrics.byStatus[status] || 0) + 1;
      if (status >= 500) ctx.log.error('unhandled', { msg: e.message, stack: e.stack });
      if (!res.headersSent)
        send(res, status, {
          error: status >= 500 && !e.status ? 'internal_error' : e.message,
          ...(e.extra || {}),
        });
    }
  });
  return server;
}
