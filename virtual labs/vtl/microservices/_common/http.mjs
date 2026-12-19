// Tiny zero-dependency HTTP toolkit shared by every VTL microservice:
// router with :params, JSON/raw body readers with hard limits, uniform error JSON, request ids, CORS, access log.
import http from "node:http";
import crypto from "node:crypto";

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}
export const bad = (m, d) => new HttpError(400, m, d);
export const unauthorized = (m = "Invalid or missing token") => new HttpError(401, m);
export const forbidden = (m = "Not allowed") => new HttpError(403, m);
export const notFound = (m = "Not found") => new HttpError(404, m);
export const conflict = (m) => new HttpError(409, m);
export const tooLarge = (m = "Payload too large") => new HttpError(413, m);
export const tooMany = (m = "Too many requests", retryAfterSec = 1) =>
  Object.assign(new HttpError(429, m), { retryAfterSec });

export function compile(pattern) {
  const keys = [];
  const src = pattern.replace(/\/:([A-Za-z_]+)(\*)?/g, (_, k, star) => {
    keys.push(k);
    return star ? "/(.+)" : "/([^/]+)";
  });
  return { re: new RegExp(`^${src}/?$`), keys };
}

export class Router {
  constructor() {
    this.routes = [];
  }
  add(method, pattern, handler, opts = {}) {
    this.routes.push({ method, ...compile(pattern), handler, opts, pattern });
    return this;
  }
  get(p, h, o) {
    return this.add("GET", p, h, o);
  }
  post(p, h, o) {
    return this.add("POST", p, h, o);
  }
  put(p, h, o) {
    return this.add("PUT", p, h, o);
  }
  patch(p, h, o) {
    return this.add("PATCH", p, h, o);
  }
  delete(p, h, o) {
    return this.add("DELETE", p, h, o);
  }
  match(method, path) {
    let pathMatched = false;
    for (const r of this.routes) {
      const m = r.re.exec(path);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method) continue;
      const params = {};
      r.keys.forEach((k, i) => {
        params[k] = decodeURIComponent(m[i + 1]);
      });
      return { route: r, params };
    }
    return { route: null, pathMatched };
  }
}

export function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    let dead = false;
    req.on("data", (c) => {
      if (dead) return;
      n += c.length;
      if (n > limit) {
        dead = true;
        reject(tooLarge(`Body exceeds ${limit} bytes`));
        req.resume();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!dead) resolve(Buffer.concat(chunks));
    });
    req.on("error", reject);
  });
}

export async function readJson(req, limit = 1_000_000) {
  const buf = await readBody(req, limit);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString("utf8"));
  } catch {
    throw bad("Body must be valid JSON");
  }
}

export function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const isStr = typeof body === "string";
  const payload = isBuf || isStr ? body : JSON.stringify(body ?? {});
  res.writeHead(status, {
    "Content-Type": isBuf
      ? "application/octet-stream"
      : isStr
        ? "text/plain; charset=utf-8"
        : "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    ...headers,
  });
  res.end(payload);
}

export function sse(res) {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.write(": open\n\n");
  const write = (event, data) => {
    if (!res.writableEnded) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  const beat = setInterval(() => {
    if (!res.writableEnded) res.write(": beat\n\n");
  }, 15000);
  beat.unref();
  res.on("close", () => clearInterval(beat));
  return {
    write,
    end: () => {
      clearInterval(beat);
      res.end();
    },
  };
}

export const reply = (status, body, headers) => ({
  __status: status,
  __body: body,
  __headers: headers,
});

export function createService({
  name,
  router,
  authenticate,
  log,
  cors = process.env.VTL_CORS_ORIGIN,
  onUpgrade,
  maxBody = 1_000_000,
}) {
  const started = Date.now();
  const server = http.createServer(async (req, res) => {
    const rid = req.headers["x-request-id"] || crypto.randomBytes(6).toString("hex");
    const t0 = Date.now();
    res.setHeader("X-Request-Id", rid);
    if (cors) {
      res.setHeader("Access-Control-Allow-Origin", cors);
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Request-Id");
      res.setHeader("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    }
    let status = 500;
    try {
      if (req.method === "OPTIONS") {
        status = 204;
        send(res, 204, "");
        return;
      }
      const url = new URL(req.url, "http://x");
      const { route, params, pathMatched } = router.match(req.method, url.pathname);
      if (!route) throw pathMatched ? new HttpError(405, "Method not allowed") : notFound();
      const ctx = {
        req,
        res,
        url,
        params,
        query: Object.fromEntries(url.searchParams),
        rid,
        user: null,
        started,
      };
      if (!route.opts.public) ctx.user = await authenticate(req, url);
      if (route.opts.roles && !route.opts.roles.includes(ctx.user.role))
        throw forbidden(`Requires role: ${route.opts.roles.join(" or ")}`);
      ctx.json = (limit = maxBody) => readJson(req, limit);
      ctx.raw = (limit = maxBody) => readBody(req, limit);
      const out = await route.handler(ctx);
      if (res.writableEnded || res.headersSent) {
        status = res.statusCode;
        return;
      }
      status = out?.__status || 200;
      send(res, status, out?.__body ?? out ?? {}, out?.__headers);
    } catch (e) {
      status = e.status || 500;
      if (res.headersSent) {
        try {
          res.end();
        } catch {
          /* socket gone */
        }
        return;
      }
      const headers = e.retryAfterSec ? { "Retry-After": String(e.retryAfterSec) } : {};
      send(
        res,
        status,
        {
          error: status === 500 ? "Internal error" : e.message,
          details: e.details,
          requestId: rid,
        },
        headers,
      );
      if (status === 500) log?.error("unhandled", { rid, err: e.stack || String(e) });
    } finally {
      log?.info("http", {
        rid,
        m: req.method,
        p: req.url.split("?")[0],
        s: status,
        ms: Date.now() - t0,
      });
    }
  });
  if (onUpgrade) server.on("upgrade", onUpgrade);
  // Keep idle connections open longer than any proxy in front of us keeps its pooled sockets (Node's default is 5 s). With the
  // default, a proxy that reused a socket just as it was closed saw ECONNRESET: the "terminal service not reachable" on first load.
  server.keepAliveTimeout = 60000;
  server.headersTimeout = 65000;
  server.requestTimeout = 0;
  return { server, started, name };
}
