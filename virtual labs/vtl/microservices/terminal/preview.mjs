// Browser preview: lets a learner open the web app they are running in their terminal (node server.js, flask run, python -m http.server…).
//
// Why a separate listener (port TERM_PREVIEW_PORT, default 4202) and not a path under the lab's own address:
//   a learner's page is arbitrary code. Served from the lab's own origin it could read the lab's sign-in token from localStorage
//   of whoever opened the link (for example a classmate). On its own origin (different port, or a different host name in
//   production) the browser keeps it away from the lab completely. The lab itself is only reached by an <iframe> or a new tab.
//
// How a request is routed
//   http://<preview-host>:4202/<preview-token>/<port>/<path>     first visit: token and learner's port in the path
//   After that a cookie (and the Referer) remember the target, so root-relative URLs in the learner's page (/app.js, /api/todos)
//   keep working exactly as they would on localhost.
// Who may reach what
//   The preview token is signed by this service (scope "preview", 8 h) and names ONE learner. A port is served only when a
//   process in that learner's own terminals is listening on it (ports.mjs). Nobody can use it to reach other services on the host.
import http from "node:http";
import net from "node:net";
import { issueToken, verifyToken } from "../_common/auth.mjs";
import { listeningFor, connectHost } from "./ports.mjs";

const COOKIE = "vtl_pv";
const SEG = /^\/([A-Za-z0-9_.-]{20,}\.[A-Za-z0-9_-]{20,})\/(\d{2,5})(\/.*)?$/;
const HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);
const PREVIEW_TTL_SEC = 8 * 3600;

const esc = (s) =>
  String(s).replace(
    /[&<>"]/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
  );

function page(status, title, body, { refresh = 0 } = {}) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">${refresh ? `<meta http-equiv="refresh" content="${refresh}">` : ""}<title>${esc(title)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f6f7f9;color:#1c2330}main{max-width:520px;margin:24px;padding:24px 28px;background:#fff;border:1px solid #dde1e7;border-radius:10px}h1{font-size:18px;margin:0 0 8px}code{background:#eef0f3;padding:1px 6px;border-radius:4px}p{margin:8px 0}.m{color:#5b6573;font-size:13px}@media(prefers-color-scheme:dark){body{background:#0d1117;color:#d6deeb}main{background:#161b22;border-color:#30363d}code{background:#21262d}.m{color:#8b949e}}</style></head><body><main><h1>${esc(title)}</h1>${body}</main></body></html>`;
  return { status, html };
}

export class PreviewServer {
  constructor({ cfg, manager, log }) {
    this.cfg = cfg;
    this.m = manager;
    this.log = log;
    this.cache = new Map(); // userId -> { at, ports }
    this.stats = { requests: 0, refused: 0, upgrades: 0 };
    this.server = http.createServer((req, res) => this.#handle(req, res));
    this.server.on("upgrade", (req, socket, head) => this.#upgrade(req, socket, head));
    this.server.keepAliveTimeout = 30000;
    this.server.on("clientError", (_e, socket) => {
      try {
        socket.destroy();
      } catch {
        /* gone */
      }
    });
  }

  listen(port, host) {
    return new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(port, host, () => {
        this.server.removeListener("error", reject);
        resolve(this.server.address().port);
      });
    });
  }

  close() {
    return new Promise((r) => {
      this.server.close(() => r());
      this.server.closeAllConnections?.();
    });
  }

  token(user) {
    return issueToken(this.cfg.secret, user, PREVIEW_TTL_SEC, { scope: "preview" });
  }

  // What the browser should open. publicBase (TERM_PREVIEW_URL) wins; otherwise the browser derives host:port from its own address.
  path(user, port, rest = "/") {
    return `/${this.token(user)}/${port}${rest.startsWith("/") ? rest : `/${rest}`}`;
  }

  // Cached for 1.5 s so a page with many assets does not rescan /proc for every request; `fresh` skips the cache.
  ports(userId, { fresh = false } = {}) {
    const hit = this.cache.get(userId);
    if (!fresh && hit && Date.now() - hit.at < 1500) return hit.ports;
    const roots = this.m
      .userSessions(userId)
      .map((s) => s.pid)
      .filter(Boolean);
    const ports = listeningFor(roots);
    this.cache.set(userId, { at: Date.now(), ports });
    return ports;
  }

  #parseCookie(req) {
    const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.cookie || "");
    if (!m) return null;
    const v = decodeURIComponent(m[1]);
    const i = v.lastIndexOf("/");
    return i > 0 ? { token: v.slice(0, i), port: Number(v.slice(i + 1)) } : null;
  }

  // Works out { user, port, entry, rest, prefixed } or an error page.
  #resolve(req) {
    const url = new URL(req.url, "http://x");
    let token;
    let port;
    let rest;
    let prefixed = false;
    const m = SEG.exec(url.pathname);
    if (m) {
      [, token, port] = m;
      port = Number(port);
      rest = (m[3] || "/") + url.search;
      prefixed = true;
    } else {
      // Root-relative request from the learner's page: the Referer names the target, else the cookie does.
      let ref = null;
      try {
        const r = new URL(req.headers.referer || "");
        const rm = SEG.exec(r.pathname);
        if (rm) ref = { token: rm[1], port: Number(rm[2]) };
      } catch {
        /* none */
      }
      const c = ref || this.#parseCookie(req);
      if (!c)
        return {
          error: page(
            404,
            "Nothing to show here",
            "<p>Open your app from the <strong>Preview</strong> panel in the lab terminal, which gives you a link with a key in it.</p>",
          ),
        };
      token = c.token;
      port = c.port;
      rest = url.pathname + url.search;
    }
    let user;
    try {
      user = verifyToken(this.cfg.secret, token);
    } catch {
      return {
        error: page(
          401,
          "This preview link has expired",
          "<p>Go back to the lab terminal and press <strong>Preview</strong> again to get a fresh link.</p>",
        ),
      };
    }
    if (user.scope !== "preview")
      return {
        error: page(
          401,
          "Not a preview link",
          "<p>This address needs a preview key from the lab.</p>",
        ),
      };
    const entry = this.ports(user.id).find((p) => p.port === port);
    if (!entry) {
      return {
        error: page(
          502,
          `Nothing is running on port ${port}`,
          `<p>Your app is not listening on port <code>${port}</code> right now.</p><p>Start it in a terminal (for example <code>npm start</code> or <code>python app.py</code>) and make sure it uses this port. Your own free port is <code>$PORT</code> in every terminal. This page checks again every few seconds.</p>`,
          { refresh: 3 },
        ),
      };
    }
    return { user, port, entry, rest, prefixed, token };
  }

  #cookieFor(token, port) {
    return `${COOKIE}=${encodeURIComponent(`${token}/${port}`)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${PREVIEW_TTL_SEC}`;
  }

  #handle(req, res) {
    this.stats.requests++;
    // /<token>/<port> without the final slash: add it, or the page's relative links would resolve one level too high.
    try {
      const u = new URL(req.url, "http://x");
      const m = SEG.exec(u.pathname);
      if (m && !m[3]) {
        res.writeHead(302, { Location: `${u.pathname}/${u.search}`, "Cache-Control": "no-store" });
        res.end();
        return;
      }
    } catch {
      /* handled below */
    }
    const r = this.#resolve(req);
    if (r.error) {
      this.stats.refused++;
      res.writeHead(r.error.status, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(req.method === "HEAD" ? undefined : r.error.html);
      return;
    }
    // First visit with a prefixed path to the app's root: set the cookie and carry on (keeps the token in the address bar for sharing a tab).
    const headers = {};
    for (const [k, v] of Object.entries(req.headers))
      if (!HOP.has(k) && k !== "host" && k !== "cookie") headers[k] = v;
    // The app sees the cookies it set itself, minus ours.
    const cookies = (req.headers.cookie || "")
      .split(/;\s*/)
      .filter((c) => c && !c.startsWith(`${COOKIE}=`))
      .join("; ");
    if (cookies) headers.cookie = cookies;
    headers.host = `localhost:${r.port}`;
    if (headers.origin) headers.origin = `http://localhost:${r.port}`;
    if (headers.referer) {
      try {
        const u = new URL(headers.referer);
        const m = SEG.exec(u.pathname);
        headers.referer = `http://localhost:${r.port}${m ? m[3] || "/" : u.pathname}${u.search}`;
      } catch {
        delete headers.referer;
      }
    }
    headers["x-forwarded-host"] = req.headers.host || "";
    headers["x-forwarded-for"] = req.socket.remoteAddress || "";
    const prefix = r.prefixed ? `/${r.token}/${r.port}` : "";
    const up = http.request(
      {
        host: connectHost(r.entry),
        port: r.port,
        method: req.method,
        path: r.rest,
        headers,
        agent: false,
      },
      (ur) => {
        const out = {};
        for (const [k, v] of Object.entries(ur.headers)) if (!HOP.has(k)) out[k] = v;
        // Keep absolute-path redirects inside the preview.
        if (out.location && typeof out.location === "string" && prefix) {
          if (out.location.startsWith("/") && !out.location.startsWith("//"))
            out.location = prefix + out.location;
          else {
            try {
              const l = new URL(out.location);
              if (
                /^(localhost|127\.0\.0\.1|\[::1\])$/.test(l.hostname) &&
                Number(l.port || 80) === r.port
              )
                out.location = prefix + l.pathname + l.search + l.hash;
            } catch {
              /* leave */
            }
          }
        }
        const setCookie = [].concat(out["set-cookie"] || []);
        setCookie.push(this.#cookieFor(r.token, r.port));
        out["set-cookie"] = setCookie;
        out["referrer-policy"] = out["referrer-policy"] || "same-origin"; // the token in the address never leaves this origin
        out["cache-control"] = out["cache-control"] || "no-store";
        res.writeHead(ur.statusCode, ur.statusMessage, out);
        ur.pipe(res);
        ur.on("error", () => res.destroy());
      },
    );
    up.on("error", () => {
      this.cache.delete(r.user.id); // the app just stopped or restarted: look again next time
      if (res.headersSent) {
        res.destroy();
        return;
      }
      const p = page(
        502,
        "Your app did not answer",
        `<p>Port <code>${r.port}</code> is open but the request failed. Check the terminal for an error message.</p>`,
        { refresh: 4 },
      );
      res.writeHead(502, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      res.end(p.html);
    });
    res.on("close", () => {
      if (!up.destroyed && !up.writableEnded) up.destroy();
    });
    req.pipe(up);
  }

  #upgrade(req, socket, head) {
    this.stats.upgrades++;
    const r = this.#resolve(req);
    if (r.error) {
      socket.end(
        `HTTP/1.1 ${r.error.status} Refused\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
      );
      return;
    }
    const up = net.connect({ host: connectHost(r.entry), port: r.port });
    socket.on("error", () => up.destroy());
    up.once("error", () => {
      try {
        socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      } catch {
        /* gone */
      }
    });
    up.once("connect", () => {
      const lines = [`${req.method} ${r.rest} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i];
        const lk = k.toLowerCase();
        if (lk === "host") lines.push(`Host: localhost:${r.port}`);
        else if (lk === "origin") lines.push(`Origin: http://localhost:${r.port}`);
        else if (lk === "cookie") {
          const c = req.rawHeaders[i + 1]
            .split(/;\s*/)
            .filter((x) => x && !x.startsWith(`${COOKIE}=`))
            .join("; ");
          if (c) lines.push(`Cookie: ${c}`);
        } else lines.push(`${k}: ${req.rawHeaders[i + 1]}`);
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
  }
}
