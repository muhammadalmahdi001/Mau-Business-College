// Generic reverse proxy from the VTL core to a microservice, so that the browser keeps talking to one origin.
// Same behaviour as the terminal proxy (HTTP incl. SSE and uploads, WebSocket upgrades, no extra trust: the signed token
// is forwarded untouched and verified again by the service). Used for the AILAB service:
//   /api/v1/ailab/*  and  /ailab/ui/*  (HTTP)        /ws/ailab  (WebSocket)
// Target: VTL_AILAB_URL (default http://127.0.0.1:4300, "off" disables). The same mechanism serves NETLAB:
//   /api/v1/netlab/*  and  /netlab/ui/*  (HTTP)        /ws/netlab  (WebSocket)     Target: VTL_NETLAB_URL (default http://127.0.0.1:4400).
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

export function parseServiceTarget(v, fallback) {
  const raw = v === undefined ? fallback : v;
  if (!raw || raw === "off") return null;
  const u = new URL(raw);
  return { host: u.hostname, port: Number(u.port) || 80 };
}

const stripBase = (url, base) =>
  base && url.startsWith(base) ? url.slice(base.length) || "/" : url;

export function attachServiceProxy(
  server,
  { name, httpRe, wsRe, base = "", target, fallbackTarget, timeoutMs = 0 },
) {
  const t = parseServiceTarget(target, fallbackTarget);
  const mainRequest = server.listeners("request");
  const mainUpgrade = server.listeners("upgrade");
  server.removeAllListeners("request");
  server.removeAllListeners("upgrade");

  server.on("request", (req, res) => {
    const path = stripBase(req.url, base);
    if (!httpRe.test(path.split("?")[0])) {
      for (const fn of mainRequest) fn.call(server, req, res);
      return;
    }
    if (!t) {
      res.writeHead(503, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: `The ${name} service is not enabled on this server` }));
      return;
    }
    const headers = {};
    for (const [k, v] of Object.entries(req.headers)) if (!HOP.has(k)) headers[k] = v;
    headers["x-forwarded-for"] = req.socket.remoteAddress || "";
    headers["x-forwarded-proto"] = req.headers["x-forwarded-proto"] || "http";
    const up = http.request(
      {
        host: t.host,
        port: t.port,
        method: req.method,
        path,
        headers,
        timeout: timeoutMs || undefined,
      },
      (ur) => {
        const out = {};
        for (const [k, v] of Object.entries(ur.headers)) if (!HOP.has(k)) out[k] = v;
        res.writeHead(ur.statusCode, out);
        ur.pipe(res);
        ur.on("error", () => res.destroy());
      },
    );
    up.on("timeout", () => up.destroy(new Error("upstream timeout")));
    up.on("error", () => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      res.writeHead(502, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: `The ${name} service is not reachable right now` }));
    });
    res.on("close", () => {
      if (!up.destroyed && !up.writableEnded) up.destroy();
    });
    req.pipe(up);
  });

  server.on("upgrade", (req, socket, head) => {
    const path = stripBase(req.url, base);
    if (!wsRe.test(path.split("?")[0])) {
      for (const fn of mainUpgrade) fn.call(server, req, socket, head);
      return;
    }
    if (!t) {
      socket.end(
        "HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Length: 0\r\n\r\n",
      );
      return;
    }
    const up = net.connect({ host: t.host, port: t.port });
    const fail = () => {
      try {
        socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      } catch {
        /* gone */
      }
    };
    up.once("error", fail);
    up.once("connect", () => {
      up.removeListener("error", fail);
      const lines = [`GET ${path} HTTP/1.1`, `Host: ${t.host}:${t.port}`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        if (req.rawHeaders[i].toLowerCase() === "host") continue;
        lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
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
      socket.on("error", end);
      up.on("close", end);
      socket.on("close", end);
    });
  });
  return { enabled: !!t, target: t };
}

export const attachAilabProxy = (server, opts = {}) =>
  attachServiceProxy(server, {
    name: "AILAB",
    httpRe: /^\/(api\/v1\/ailab|ailab\/ui)(\/|$)/,
    wsRe: /^\/ws\/ailab$/,
    target: process.env.VTL_AILAB_URL,
    fallbackTarget: "http://127.0.0.1:4300",
    ...opts,
  });

export const attachNetlabProxy = (server, opts = {}) =>
  attachServiceProxy(server, {
    name: "NETLAB",
    httpRe: /^\/(api\/v1\/netlab|netlab\/ui)(\/|$)/,
    wsRe: /^\/ws\/netlab$/,
    target: process.env.VTL_NETLAB_URL,
    fallbackTarget: "http://127.0.0.1:4400",
    ...opts,
  });
