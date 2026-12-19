import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRegistry, meta } from "./registry.mjs";
import { Store } from "./store.mjs";
import { login, verify, canUse, USERS, issue } from "./auth.mjs";
import { VErr, forbid } from "./util.mjs";
import { Autopilot } from "./autopilot.mjs";
import { emit, listEvents, PUBLISHED } from "./events.mjs";
import { verifyRequest, exchangeJwt, PORTAL_SECRET } from "./portal.mjs";
import { buildRegister } from "./register.mjs";
import { buildOpenApi } from "./openapi.mjs";
import { Bucket } from "./lib/ratelimit.mjs";
import { attachCollab } from "./collab.mjs";
import { attachTerminalProxy } from "./lib/proxy.mjs";
import { attachAilabProxy, attachNetlabProxy } from "./lib/svcproxy.mjs";
import { viewByToken, signByToken } from "./lib/esign.mjs";
import { handleLearnerRoute, recordRun } from "./learner/index.mjs";
const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "web");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".htm": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".cjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".map": "application/json",
  ".webmanifest": "application/manifest+json",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
};
const esignBucket = new Bucket(20, 0.5);
export const VERSION = "5.0.0-batch5";
const SYSTEM = { id: "system", name: "Autopilot", role: "admin" };

export function makeCtx(store, registry, user) {
  return {
    user,
    store,
    registry,
    system: user.id === "system",
    now: () => new Date(),
    ws: store.scope(`ws:${user.id}`),
    shared: store.scope("shared"),
    sys: store.scope("sys"),
    wsOf: (id) => {
      forbid(
        ["trainer", "admin"].includes(user.role) || id === user.id,
        "Workspace isolation: you may only access your own workspace",
      );
      return store.scope(`ws:${id}`);
    },
    audit: (action, ref, detail) => store.audit(user.id, action, ref, detail),
    emit: (type, data) => emit(store, type, data, user.id),
  };
}
export function coerce(m, raw = {}) {
  const out = {};
  for (const fld of m.fields) {
    let v = raw[fld.name];
    if (v === undefined || v === "") v = fld.default;
    if (fld.type === "number") {
      v = Number(v);
      if (!Number.isFinite(v)) throw new VErr(`${fld.name} must be a number`);
    } else if (fld.type === "json") {
      if (typeof v === "string") {
        try {
          v = JSON.parse(v);
        } catch (e) {
          throw new VErr(`${fld.name} is not valid JSON: ${e.message}`);
        }
      }
    } else v = v == null ? "" : String(v);
    out[fld.name] = v;
  }
  return out;
}
// One execution path for humans (HTTP) and for the autopilot, so behaviour, persistence and audit are identical.
export async function execute(store, registry, user, s, rawInput) {
  const ctx = makeCtx(store, registry, user),
    input = coerce(s, rawInput),
    t0 = Date.now();
  let result;
  try {
    result = await s.run(input, ctx);
  } catch (e) {
    store.audit(user.id, "service.error", s.id, { message: e.message });
    recordRun({
      store,
      user,
      service: s,
      input,
      outcome: { ok: false, error: e.message, ms: Date.now() - t0 },
    });
    throw e;
  }
  let attempt = 0;
  if (!ctx.system) {
    const key = `attempt:${s.id}`,
      prev = ctx.ws.get(key) || { count: 0, history: [] };
    prev.count++;
    prev.last = { input, result, at: new Date().toISOString() };
    prev.history = [...prev.history, { n: prev.count, at: prev.last.at, ok: true }].slice(-20);
    if (!s.stateful) ctx.ws.put(key, prev);
    attempt = prev.count;
    store.audit(user.id, "service.run", s.id, { ms: Date.now() - t0, attempt });
  }
  recordRun({ store, user, service: s, input, outcome: { ok: true, result, ms: Date.now() - t0 } });
  return { id: s.id, result, attempt, ms: Date.now() - t0 };
}
export async function createApp({
  only,
  dataDir = process.env.VTL_DATA || path.join(process.cwd(), "data"),
  autopilot = false,
  tickMs,
} = {}) {
  const registry = await loadRegistry(only),
    store = new Store(dataDir),
    BASE = (process.env.VTL_BASE_PATH || "").replace(/\/$/, ""),
    started = Date.now();
  store.onAudit = (e) => {
    if (PUBLISHED.has(e.action))
      emit(store, e.action, { ref: e.ref, ...e.detail }, e.actor, new Date(e.ts));
  };
  const pilot = new Autopilot({
    registry,
    store,
    tickMs,
    execute: (m, input) => execute(store, registry, SYSTEM, m, input),
  });
  const bucket = new Bucket(
    +process.env.VTL_RATE_BURST || 120,
    +process.env.VTL_RATE_PER_SEC || 20,
  );
  let regCache = null;
  const send = (res, code, body, type = "application/json", extra = {}) => {
    res.writeHead(code, {
      "Content-Type": type,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...(type.startsWith("text/html")
        ? {
            "Content-Security-Policy": `default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'self'; frame-src 'self' http://*:${process.env.VTL_PREVIEW_PORT || 4202} https://*:${process.env.VTL_PREVIEW_PORT || 4202}${process.env.VTL_PREVIEW_FRAME_SRC ? ` ${process.env.VTL_PREVIEW_FRAME_SRC}` : ""}`,
          }
        : {}),
      ...(process.env.VTL_CORS_ORIGIN
        ? {
            "Access-Control-Allow-Origin": process.env.VTL_CORS_ORIGIN,
            "Access-Control-Allow-Headers":
              "Content-Type, Authorization, X-VTL-Timestamp, X-VTL-Signature",
            "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
          }
        : {}),
      ...extra,
    });
    res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
  };
  const raw = (req) =>
    new Promise((ok, no) => {
      let b = "";
      req.on("data", (c) => {
        b += c;
        if (b.length > 2e6) {
          no(new VErr("Payload too large", undefined, 413));
          req.destroy();
        }
      });
      req.on("end", () => ok(b));
    });
  const parse = (b) => {
    try {
      return b ? JSON.parse(b) : {};
    } catch {
      throw new VErr("Body must be JSON", undefined, 400);
    }
  };
  const portalAuth = (req, p, search, bodyText) => {
    const r = verifyRequest({
      secret: PORTAL_SECRET(),
      ts: req.headers["x-vtl-timestamp"],
      sig: req.headers["x-vtl-signature"],
      method: req.method,
      path: p + search,
      body: bodyText,
    });
    if (!r.ok) throw new VErr(`Portal request rejected: ${r.reason}`, undefined, 401);
  };
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://x");
      let p = url.pathname;
      if (BASE && p.startsWith(BASE)) p = p.slice(BASE.length) || "/";
      if (req.method === "OPTIONS") return send(res, 204, "");
      if (p === "/learner")
        return send(res, 301, "", "text/plain", { Location: (BASE || "") + "/learner/" });
      if (p === "/learner/") p = "/learner/index.html";
      if (!p.startsWith("/api/")) {
        const rel =
            p === "/" ? "index.html" : path.normalize(p.slice(1)).replace(/^(\.\.[/\\])+/, ""),
          full = path.join(WEB, rel);
        if (
          !full.startsWith(WEB + path.sep) ||
          !fs.existsSync(full) ||
          fs.statSync(full).isDirectory()
        )
          return send(res, 404, "Not found", "text/plain");
        return send(
          res,
          200,
          fs.readFileSync(full),
          MIME[path.extname(full)] || "application/octet-stream",
        );
      }
      if (p === "/api/v1/health")
        return send(res, 200, {
          ok: true,
          services: registry.size,
          version: VERSION,
          autopilot: !!pilot.timer,
          uptimeSec: Math.round((Date.now() - started) / 1000),
        });
      if (p === "/api/v1/auth/login" && req.method === "POST") {
        const b = parse(await raw(req));
        return send(res, 200, login(b.username, b.password));
      }
      if (p.startsWith("/api/v1/public/esign/")) {
        // employer signing link: authenticated by the one-time token + code, not by a login
        const ip = req.socket.remoteAddress || "";
        if (!esignBucket.take(ip).ok) return send(res, 429, { error: "too many requests" });
        const token = decodeURIComponent(p.slice("/api/v1/public/esign/".length));
        if (req.method === "GET")
          return send(res, 200, viewByToken(store, token, new Date().toISOString()));
        if (req.method === "POST") {
          const b = parse(await raw(req));
          return send(
            res,
            200,
            signByToken(
              store,
              token,
              {
                otp: b.otp,
                typedName: b.typedName,
                agree: b.agree,
                ip,
                ua: String(req.headers["user-agent"] || ""),
              },
              new Date().toISOString(),
            ),
          );
        }
        return send(res, 405, { error: "GET or POST" });
      }
      if (p === "/api/v1/auth/users")
        return send(
          res,
          200,
          Object.values(USERS).map((u) => ({ id: u.id, name: u.name, role: u.role })),
        );
      // ---- portal integration (service-to-service) ----
      if (p === "/api/v1/portal/sso/exchange" && req.method === "POST") {
        const b = parse(await raw(req)),
          u = exchangeJwt(b.jwt, {
            issuer: process.env.VTL_PORTAL_ISSUER,
            audience: process.env.VTL_PORTAL_AUDIENCE,
          });
        store.audit(u.id, "sso.login", "portal", { role: u.role });
        return send(res, 200, { token: issue(u), user: u });
      }
      if (p.startsWith("/api/v1/portal/")) {
        const bodyText = req.method === "POST" ? await raw(req) : "";
        portalAuth(req, p, url.search, bodyText);
        if (p === "/api/v1/portal/events" && req.method === "GET")
          return send(
            res,
            200,
            listEvents(
              store,
              +url.searchParams.get("after") || 0,
              Math.min(500, +url.searchParams.get("limit") || 200),
            ),
          );
        if (p === "/api/v1/portal/ack" && req.method === "POST") {
          const b = parse(bodyText),
            s = registry.get("EVL-015");
          if (!s) throw new VErr("EVL-015 not loaded", undefined, 404);
          const o = await execute(
            store,
            registry,
            { id: "portal", name: "Portal", role: "admin" },
            s,
            { action: "ack", messageId: b.messageId, portalReceipt: b.receipt, portalHash: b.hash },
          );
          return send(res, 200, o.result);
        }
        if (p === "/api/v1/portal/roster" && req.method === "POST") {
          const b = parse(bodyText);
          if (!Array.isArray(b.users)) throw new VErr("roster body needs users[]");
          const S = store.scope("sys"),
            dir = S.get("directory") || { users: {}, version: 0 };
          let added = 0,
            updated = 0;
          for (const u of b.users) {
            if (!u?.id || !/^[\w.@-]{1,64}$/.test(u.id))
              throw new VErr(`invalid roster id: ${u?.id}`);
            if (dir.users[u.id]) updated++;
            else added++;
            dir.users[u.id] = { ...dir.users[u.id], ...u, syncedAt: new Date().toISOString() };
          }
          dir.version++;
          S.put("directory", dir);
          store.audit("portal", "portal.roster", "roster", {
            added,
            updated,
            total: Object.keys(dir.users).length,
          });
          return send(res, 200, { accepted: b.users.length, added, updated, version: dir.version });
        }
        return send(res, 404, { error: "Not found" });
      }
      const user = verify((req.headers.authorization || "").replace(/^Bearer /, "")),
        ctx = makeCtx(store, registry, user),
        staff = ["trainer", "admin"].includes(user.role);
      if (p === "/api/v1/services")
        return send(
          res,
          200,
          [...registry.values()].filter((m) => canUse(user.role, m.actor)).map(meta),
        );
      let m;
      if ((m = p.match(/^\/api\/v1\/services\/([A-Z]+-\d+)\/run$/)) && req.method === "POST") {
        const s = registry.get(m[1]);
        if (!s) throw new VErr("Unknown service", undefined, 404);
        forbid(canUse(user.role, s.actor), `This service requires role ${s.actor}`);
        const rl = bucket.take(user.id);
        if (!rl.ok)
          return send(
            res,
            429,
            { error: `Rate limit: retry in ${rl.retryAfterSec}s` },
            "application/json",
            { "Retry-After": String(rl.retryAfterSec) },
          );
        return send(res, 200, await execute(store, registry, user, s, parse(await raw(req)).input));
      }
      if (p.startsWith("/api/v1/learner/")) {
        const body = ["POST", "PUT"].includes(req.method) ? parse(await raw(req)) : {},
          query = Object.fromEntries(url.searchParams.entries());
        const rc = { user, store, registry, ctx, query, body, now: new Date() };
        const out = await handleLearnerRoute(rc, req.method, p.slice("/api/v1/learner".length));
        if (!out) return send(res, 404, { error: "Not found" });
        return send(res, out.status, out.body);
      }
      if (p === "/api/v1/workspace")
        return send(
          res,
          200,
          ctx.ws.keys("attempt:").map((k) => {
            const a = ctx.ws.get(k);
            return {
              id: k.slice(8),
              attempts: a.count,
              lastAt: a.last.at,
              lastInput: a.last.input,
            };
          }),
        );
      if ((m = p.match(/^\/api\/v1\/workspace\/([A-Z]+-\d+)$/))) {
        const a = ctx.ws.get(`attempt:${m[1]}`);
        return a ? send(res, 200, a) : send(res, 404, { error: "No saved work for this feature" });
      }
      if (p === "/api/v1/register") {
        if (!regCache || Date.now() - regCache.at > 60000 || url.searchParams.get("refresh"))
          regCache = { at: Date.now(), data: await buildRegister(registry, store, makeCtx) };
        return send(res, 200, regCache.data);
      }
      if (p === "/api/v1/openapi.json")
        return send(res, 200, buildOpenApi(registry, { baseUrl: BASE + "/api/v1" }));
      if (p === "/api/v1/audit/verify") {
        forbid(staff, "Trainer/admin only");
        return send(res, 200, store.verifyAudit());
      }
      if (p === "/api/v1/system/status") {
        forbid(staff, "Trainer/admin only");
        const byLab = {};
        for (const s of registry.values()) byLab[s.lab] = (byLab[s.lab] || 0) + 1;
        return send(res, 200, {
          version: VERSION,
          uptimeSec: Math.round((Date.now() - started) / 1000),
          autopilotRunning: !!pilot.timer,
          tickMs: pilot.tickMs,
          jobs: pilot.status(),
          events: listEvents(store, Math.max(0, (store.scope("events").get("seq") || 0) - 10), 10),
          audit: store.verifyAudit(),
          services: registry.size,
          byLab,
          namespaces: store.namespaces().length,
        });
      }
      if ((m = p.match(/^\/api\/v1\/system\/jobs\/([A-Z]+-\d+)\/run$/)) && req.method === "POST") {
        forbid(user.role === "admin", "Admin only");
        return send(res, 200, await pilot.runJob(m[1], `manual:${user.id}`));
      }
      return send(res, 404, { error: "Not found" });
    } catch (e) {
      send(res, e.status || 500, { error: e.message, details: e.details });
      if (!e.status) console.error(e);
    }
  });
  attachCollab(server, store, { base: BASE });
  attachTerminalProxy(server, { base: BASE }); // /api/v1/terminal/* and /ws/terminal/* -> terminal microservice (VTL_TERMINAL_URL)
  attachAilabProxy(server, { base: BASE }); // /api/v1/ailab/*, /ailab/ui/* and /ws/ailab -> AILAB microservice (VTL_AILAB_URL)
  attachNetlabProxy(server, { base: BASE }); // /api/v1/netlab/*, /netlab/ui/* and /ws/netlab -> NETLAB microservice (VTL_NETLAB_URL)
  if (autopilot) pilot.start();
  server.on("close", () => pilot.stop());
  return { server, registry, store, pilot };
}
