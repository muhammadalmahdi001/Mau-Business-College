// Reverse proxy from the VTL core to the terminal microservice, so the browser only ever talks to one origin:
//   /api/v1/terminal/*   HTTP (JSON, uploads, downloads, server-sent events)  ->  <target>/api/v1/terminal/*
//   /ws/terminal/<id>    WebSocket                                            ->  <target>/ws/terminal/<id>
// The microservice verifies the same signed token itself, so the proxy adds no trust: it forwards the Authorization header
// (and the ?token= query for sockets) untouched. Target: VTL_TERMINAL_URL (default http://127.0.0.1:4200, "off" disables).
//
// Reliability: every upstream request uses a FRESH connection (agent: false, "Connection: close"). Pooled keep-alive sockets were the
// cause of intermittent "terminal service not reachable" errors on first load: the service closed an idle socket at the same moment
// the proxy reused it. Idempotent requests (GET/HEAD/OPTIONS) are retried on a connection-level failure before any byte is sent
// to the browser; WebSocket connects are retried too. Other methods are never replayed (their body has already been consumed).
import http from "node:http";
import net from "node:net";

const HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
  "host",
]);
const HTTP_RE = /^\/api\/v1\/terminal(\/|$)/;
const WS_RE = /^\/ws\/terminal\/[\w-]{3,40}$/;
const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);
const TRANSIENT = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "ETIMEDOUT",
  "ECONNABORTED",
  "EAI_AGAIN",
]);
const RETRY_DELAYS = [60, 250, 600];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseTarget(v) {
  const raw = v === undefined ? "http://127.0.0.1:4200" : v;
  if (!raw || raw === "off") return null;
  const u = new URL(raw);
  return { host: u.hostname, port: Number(u.port) || 80 };
}

const stripBase = (url, base) => {
  if (base && url.startsWith(base)) return url.slice(base.length) || "/";
  return url;
};

export function attachTerminalProxy(
  server,
  {
    base = "",
    target = process.env.VTL_TERMINAL_URL,
    timeoutMs = 0,
    retries = RETRY_DELAYS.length,
  } = {},
) {
  const t = parseTarget(target);
  const stats = { requests: 0, retried: 0, failed: 0 };
  const mainRequest = server.listeners("request");
  const mainUpgrade = server.listeners("upgrade");
  server.removeAllListeners("request");
  server.removeAllListeners("upgrade");

  const unreachable = (res) => {
    stats.failed++;
    if (res.headersSent) {
      res.destroy();
      return;
    }
    res.writeHead(502, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify({ error: "The terminal service is not reachable right now" }));
  };

  // One attempt. Resolves { ok: true } once the response has been handed to the browser, or { ok: false, err } when the
  // connection failed before anything was sent (so the caller may try again).
  const attempt = (req, res, path, headers, body) =>
    new Promise((resolve) => {
      let settled = false;
      const done = (v) => {
        if (!settled) {
          settled = true;
          resolve(v);
        }
      };
      const up = http.request(
        {
          host: t.host,
          port: t.port,
          method: req.method,
          path,
          headers: { ...headers, connection: "close" },
          agent: false,
          timeout: timeoutMs || undefined,
        },
        (ur) => {
          const out = {};
          for (const [k, v] of Object.entries(ur.headers)) if (!HOP.has(k)) out[k] = v;
          res.writeHead(ur.statusCode, out);
          ur.pipe(res);
          ur.on("error", () => res.destroy());
          ur.on("end", () => done({ ok: true }));
          done({ ok: true, streaming: true });
        },
      );
      up.on("timeout", () =>
        up.destroy(Object.assign(new Error("upstream timeout"), { code: "ETIMEDOUT" })),
      );
      up.on("error", (err) => done({ ok: false, err, sent: res.headersSent }));
      res.on("close", () => {
        if (!up.destroyed && !up.writableEnded) up.destroy();
      });
      if (body) up.end(body);
      else req.pipe(up);
    });

  server.on("request", async (req, res) => {
    const path = stripBase(req.url, base);
    if (!HTTP_RE.test(path.split("?")[0])) {
      for (const fn of mainRequest) fn.call(server, req, res);
      return;
    }
    if (!t) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "The terminal service is not enabled on this server" }));
      return;
    }
    stats.requests++;
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k)) headers[k] = v;
    headers["x-forwarded-for"] = req.socket.remoteAddress || "";
    headers["x-forwarded-proto"] = req.headers["x-forwarded-proto"] || "http";
    const safe = SAFE.has(req.method);
    for (let i = 0; ; i++) {
      const r = await attempt(req, res, path, headers);
      if (r.ok) return;
      const transient = TRANSIENT.has(r.err?.code) || /socket hang up/i.test(r.err?.message || "");
      if (safe && transient && !r.sent && i < retries && !res.destroyed) {
        stats.retried++;
        await sleep(RETRY_DELAYS[i] ?? 600);
        continue;
      }
      unreachable(res);
      return;
    }
  });

  const connectUp = async () => {
    for (let i = 0; ; i++) {
      try {
        return await new Promise((resolve, reject) => {
          const s = net.connect({ host: t.host, port: t.port });
          s.once("error", reject);
          s.once("connect", () => {
            s.removeListener("error", reject);
            resolve(s);
          });
        });
      } catch (e) {
        if (i >= retries || !TRANSIENT.has(e.code)) throw e;
        stats.retried++;
        await sleep(RETRY_DELAYS[i] ?? 600);
      }
    }
  };

  server.on("upgrade", async (req, socket, head) => {
    const path = stripBase(req.url, base);
    if (!WS_RE.test(path.split("?")[0])) {
      for (const fn of mainUpgrade) fn.call(server, req, socket, head);
      return;
    }
    if (!t) {
      socket.end(
        "HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      );
      return;
    }
    let up;
    socket.on("error", () => {
      try {
        up?.destroy();
      } catch {
        /* gone */
      }
    });
    try {
      up = await connectUp();
    } catch {
      stats.failed++;
      try {
        socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      } catch {
        /* gone */
      }
      return;
    }
    if (socket.destroyed) {
      up.destroy();
      return;
    }
    const lines = [`GET ${path} HTTP/1.1`, `Host: ${t.host}:${t.port}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) {
      const k = req.rawHeaders[i];
      if (k.toLowerCase() === "host") continue;
      lines.push(`${k}: ${req.rawHeaders[i + 1]}`);
    }
    up.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (head?.length) up.write(head);
    up.pipe(socket);
    socket.pipe(up);
    const end = () => {
      up.destroy();
      socket.destroy();
    };
    up.on("error", end);
    up.on("close", end);
    socket.on("close", end);
  });
  return { enabled: !!t, target: t, stats };
}
