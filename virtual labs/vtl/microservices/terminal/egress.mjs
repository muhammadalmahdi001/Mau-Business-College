// Egress proxy: the only way a learner shell is told to reach the internet (HTTP_PROXY / HTTPS_PROXY).
//  - Authenticated with Basic credentials (user id : per-session secret), so traffic is attributed and revocable.
//  - Destination host must match the allow-list (npm, PyPI, GitHub, model hubs...). Wildcards: *.example.org.
//  - Only ports 80/443. The name is resolved ONCE here and the connection goes to that address, and addresses in private,
//    loopback, link-local or metadata ranges are refused (no SSRF into the lab network, no DNS rebinding).
//  - Per-user byte accounting with a quota, concurrent-connection cap, idle timeout, and a ring of recent denials.
// Honest limit: this governs tools that honour proxy settings. A program that opens raw sockets ignores it; production
// must also apply a network policy at the container/host level (docs/TERMINAL.md).
import http from "node:http";
import net from "node:net";
import dns from "node:dns/promises";

export function hostAllowed(host, patterns) {
  const h = String(host).toLowerCase().replace(/\.$/, "");
  return patterns.some((p) => {
    const pat = p.toLowerCase();
    if (pat.startsWith("*.")) return h === pat.slice(2) || h.endsWith(pat.slice(1));
    return h === pat;
  });
}

export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (
      v === "::1" ||
      v === "::" ||
      v.startsWith("fe80") ||
      v.startsWith("fc") ||
      v.startsWith("fd")
    )
      return true;
    const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    return m ? isPrivateAddress(m[1]) : false;
  }
  return true;
}

// Try each resolved address in turn (IPv4 first) with a short connect timeout, so one unroutable address cannot stall a download.
export function connectAny(addresses, port, { timeoutMs = 6000 } = {}) {
  return new Promise((resolve, reject) => {
    let i = 0;
    const next = (lastErr) => {
      if (i >= addresses.length) {
        reject(lastErr || new Error("no address reachable"));
        return;
      }
      const sock = net.connect({ host: addresses[i++], port });
      const timer = setTimeout(() => {
        sock.destroy();
        next(new Error("connect timeout"));
      }, timeoutMs);
      sock.once("connect", () => {
        clearTimeout(timer);
        sock.removeAllListeners("error");
        resolve(sock);
      });
      sock.once("error", (e) => {
        clearTimeout(timer);
        sock.destroy();
        next(e);
      });
    };
    next();
  });
}

export class EgressProxy {
  constructor({
    allowedHosts,
    quotaBytesPerUser,
    audit,
    log,
    allowPrivate = false,
    idleMs = 120000,
    maxConnsPerUser = 64,
    resolver = (h) => dns.lookup(h, { all: true }),
  }) {
    this.allowedHosts = allowedHosts;
    this.quota = quotaBytesPerUser;
    this.audit = audit;
    this.log = log;
    this.allowPrivate = allowPrivate;
    this.idleMs = idleMs;
    this.maxConns = maxConnsPerUser;
    this.resolver = resolver;
    this.creds = new Map(); // secret -> userId
    this.usage = new Map(); // userId -> { bytes, requests, denied, conns }
    this.denials = [];
    this.server = http.createServer((req, res) => this.#plain(req, res));
    this.server.on("connect", (req, socket, head) => this.#connect(req, socket, head));
    this.server.on("clientError", (_e, socket) => {
      try {
        socket.destroy();
      } catch {
        /* gone */
      }
    });
  }

  register(userId, secret) {
    this.creds.set(secret, userId);
  }
  revoke(secret) {
    this.creds.delete(secret);
  }
  urlFor(host, port, userId, secret) {
    return `http://${encodeURIComponent(userId)}:${secret}@${host}:${port}`;
  }

  #user(req) {
    const h = req.headers["proxy-authorization"];
    if (!h || !/^Basic /i.test(h)) return null;
    const raw = Buffer.from(h.slice(6), "base64").toString("utf8");
    const i = raw.indexOf(":");
    if (i < 0) return null;
    const secret = raw.slice(i + 1);
    const user = this.creds.get(secret);
    return user && decodeURIComponent(raw.slice(0, i)) === user ? user : null;
  }

  #u(user) {
    if (!this.usage.has(user)) this.usage.set(user, { bytes: 0, requests: 0, denied: 0, conns: 0 });
    return this.usage.get(user);
  }

  #deny(user, host, reason) {
    const u = this.#u(user || "?");
    u.denied++;
    const row = { ts: new Date().toISOString(), user: user || null, host, reason };
    this.denials.push(row);
    if (this.denials.length > 200) this.denials.shift();
    this.audit?.write(user || "unknown", "egress.denied", host, { reason });
    this.log?.warn("egress denied", row);
  }

  async #target(host, port, user) {
    if (!hostAllowed(host, this.allowedHosts)) return { error: "host not on the allow-list" };
    if (![80, 443].includes(port)) return { error: "only ports 80 and 443 are allowed" };
    const u = this.#u(user);
    if (u.bytes >= this.quota) return { error: "download quota used up" };
    if (u.conns >= this.maxConns) return { error: "too many open connections" };
    let addrs;
    if (net.isIP(host)) addrs = [{ address: host }];
    else {
      try {
        addrs = await this.resolver(host);
      } catch {
        return { error: "name does not resolve" };
      }
    }
    const okAll = addrs
      .filter((a) => this.allowPrivate || !isPrivateAddress(a.address))
      .sort((a, b) => (net.isIPv4(a.address) ? 0 : 1) - (net.isIPv4(b.address) ? 0 : 1));
    if (!okAll.length) return { error: "resolves to a private or reserved address" };
    return { address: okAll[0].address, addresses: okAll.map((a) => a.address) };
  }

  #pipe(a, b, user) {
    const u = this.#u(user);
    u.conns++;
    let closed = false;
    const done = () => {
      if (!closed) {
        closed = true;
        u.conns--;
        a.destroy();
        b.destroy();
      }
    };
    const count = (n) => {
      u.bytes += n;
      if (u.bytes > this.quota * 1.02) done();
    };
    a.on("data", (d) => count(d.length));
    b.on("data", (d) => count(d.length));
    a.setTimeout(this.idleMs, done);
    b.setTimeout(this.idleMs, done);
    a.on("error", done);
    b.on("error", done);
    a.on("close", done);
    b.on("close", done);
    a.pipe(b);
    b.pipe(a);
  }

  async #connect(req, socket, head) {
    const user = this.#user(req);
    const [host, portStr] = String(req.url).split(":");
    const port = Number(portStr) || 443;
    if (!user) {
      socket.end(
        'HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="vtl"\r\nContent-Length: 0\r\n\r\n',
      );
      return;
    }
    const t = await this.#target(host, port, user);
    if (t.error) {
      this.#deny(user, host, t.error);
      socket.end(`HTTP/1.1 403 Forbidden\r\nX-VTL-Egress: ${t.error}\r\nContent-Length: 0\r\n\r\n`);
      return;
    }
    let up;
    try {
      up = await connectAny(t.addresses || [t.address], port);
    } catch {
      try {
        socket.end("HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\n\r\n");
      } catch {
        /* gone */
      }
      return;
    }
    this.#u(user).requests++;
    socket.write("HTTP/1.1 200 Connection Established\r\n\r\n");
    if (head?.length) up.write(head);
    this.#pipe(socket, up, user);
  }

  async #plain(req, res) {
    const user = this.#user(req);
    if (!user) {
      res.writeHead(407, { "Proxy-Authenticate": 'Basic realm="vtl"' });
      res.end();
      return;
    }
    let url;
    try {
      url = new URL(req.url);
    } catch {
      res.writeHead(400);
      res.end("absolute URL required");
      return;
    }
    if (url.protocol !== "http:") {
      res.writeHead(400);
      res.end("only http:// is proxied here; https uses CONNECT");
      return;
    }
    const t = await this.#target(url.hostname, Number(url.port) || 80, user);
    if (t.error) {
      this.#deny(user, url.hostname, t.error);
      res.writeHead(403, { "X-VTL-Egress": t.error });
      res.end(t.error);
      return;
    }
    const headers = { ...req.headers };
    delete headers["proxy-authorization"];
    delete headers["proxy-connection"];
    const up = http.request(
      {
        host: t.address,
        port: Number(url.port) || 80,
        method: req.method,
        path: url.pathname + url.search,
        headers: { ...headers, host: url.host },
      },
      (ur) => {
        res.writeHead(ur.statusCode, ur.headers);
        const u = this.#u(user);
        ur.on("data", (d) => {
          u.bytes += d.length;
        });
        ur.pipe(res);
      },
    );
    this.#u(user).requests++;
    up.setTimeout(this.idleMs, () => up.destroy());
    up.on("error", () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    req.pipe(up);
  }

  stats(userId) {
    if (userId)
      return {
        ...(this.usage.get(userId) || { bytes: 0, requests: 0, denied: 0, conns: 0 }),
        quotaBytes: this.quota,
      };
    return {
      users: Object.fromEntries(this.usage),
      denials: this.denials.slice(-50),
      allowedHosts: this.allowedHosts,
      quotaBytes: this.quota,
    };
  }

  listen(port, host = "127.0.0.1") {
    return new Promise((resolve, reject) => {
      this.server.once("error", reject);
      this.server.listen(port, host, () => resolve(this.server.address().port));
    });
  }

  close() {
    return new Promise((r) => {
      this.server.close(() => r());
      this.server.closeAllConnections?.();
    });
  }
}
