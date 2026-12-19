// MAU unified gateway: one origin (e.g. https://vbl.mau.ac.ke) in front of two independent runtimes.
//   /                       -> platform home + unified sign-in (this gateway)
//   /app, /api/v1/*, /integration/v1/*, /lab ...  -> VBL (original absolute paths preserved, so VBL's frontend works unchanged)
//   /vbl/*                  -> VBL alias (prefix stripped)           /api/v1/vbl/* -> VBL /api/v1/*
//   /vtl/*                  -> VTL (served under its VTL_BASE_PATH)  /api/v1/vtl/* -> VTL /vtl/api/v1/*
//   /api/v1/integration/*   -> integration services (identity, SSO, events, data exchange, audit)
//   /health/*               -> platform health
// If one subsystem is down the other keeps working and the gateway answers 503 for the dead one (INT-010).
import http from "node:http";
import net from "node:net";
import { readFileSync, existsSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, normalize, extname } from "node:path";
import { randomUUID, randomBytes } from "node:crypto";
import { loadConfig, assertProduction } from "../configuration/config.mjs";
import { Store } from "../identity-mapping/store.mjs";
import { Audit } from "../audit/audit.mjs";
import { Sso, HttpError } from "../sso/sso.mjs";
import { EventBus, VtlPoller } from "../event-bus/bus.mjs";
import { ServiceRegistry } from "../service-discovery/registry.mjs";
import { HealthMonitor } from "../health/health.mjs";
import { list as listRecords, KINDS, SOURCE_MATRIX } from "../data-exchange/exchange.mjs";
import {
  VBL_TO_VTL,
  NEUTRAL,
  INTEGRATION_ROOT,
  PORTAL_TO_VBL,
  vtlRoleFor,
} from "../authentication/roles.mjs";
import { check } from "../../shared/utilities/schema.mjs";
import {
  ALL as CONTRACTS,
  login as loginSchema,
  identityUpsert,
  subscription as subSchema,
  CONTRACT_VERSION,
} from "../../shared/schemas/definitions.mjs";
import { RateLimiter } from "../../shared/utilities/ratelimit.mjs";
import { logger } from "../../shared/utilities/log.mjs";
import { hmacHex, safeEq, sha256 } from "../../shared/utilities/sig.mjs";
import { SecretBox, inspect as inspectSecrets } from "../secrets/secretbox.mjs";
import { Metrics } from "../observability/metrics.mjs";
import { VblPublisher } from "../publishers/vbl-publisher.mjs";
import { applyLifecycle } from "../lifecycle/lifecycle.mjs";
import { portalLogin } from "../portal/portal-sso.mjs";
import { AbuseGuard } from "../security/abuse.mjs";
import { makeLimiter } from "../security/ratestore.mjs";
import { StepUp } from "../security/stepup.mjs";
import { reloadConfig } from "../ops/reload.mjs";
import { createVtlUi } from "./vtl-ui.mjs";
import { readEnvFile } from "../ops/envfile.mjs";
import { dashboard, timeline, search, timetableIcs, worklist } from "../dashboard/dashboard.mjs";
import { resolveLink, unitLinks } from "../links/links.mjs";
import { subjectExport, eraseSubject } from "../governance/subject.mjs";
import {
  exportAudit,
  archiveAudit,
  verifyArchives,
  loadSigner,
} from "../governance/auditexport.mjs";
import { OidcClient } from "../portal/oidc.mjs";
import { NotificationBridge } from "../publishers/vbl-notifications.mjs";
import { WebhookEnricher } from "../publishers/webhook-enrich.mjs";
import { buildRoleMaps, ROLE_ROWS } from "../authentication/role-table.mjs";

const here = dirname(fileURLToPath(import.meta.url)),
  PUBLIC = join(here, "public");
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
  ".ico": "image/x-icon",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
};
const GATEWAY_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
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
const outagePage = (service) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="15"><title>${service.toUpperCase()} temporarily unavailable</title><link rel="stylesheet" href="/platform/platform.css"></head><body><header class="top"><div class="brand">MAU <span>Virtual Learning &amp; Practical Training</span></div></header><main><section class="card narrow" role="status"><h1>${service === "vtl" ? "Virtual Technology Lab" : "Virtual Business Lab"} is temporarily unavailable</h1><p class="muted">The other lab and your platform sign-in are not affected. This page checks again every 15 seconds.</p><p><a class="tile" href="/platform/">Back to the platform home</a></p></section></main></body></html>`;
const OUTAGE_CSP =
  "default-src 'none'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const RID = /^[A-Za-z0-9._-]{8,64}$/,
  REJECT = [
    [/window/, "timestamp"],
    [/signature/, "signature"],
    [/malformed|missing/, "malformed"],
    [/no secret/, "no_secret"],
    [/store_full/, "replay_store_full"],
    [/^replay/, "replay"],
  ];
const rejectLabel = (why) => (REJECT.find(([re]) => re.test(String(why))) || [0, "other"])[1];
const iso = (e) => (e ? new Date(e * 1000).toISOString() : null);
const INJECT =
  '<link rel="stylesheet" href="/platform/shell.css"><script src="/platform/shell.js" defer></script>';

export function createGateway(over = {}) {
  const cfg = over.cfg || loadConfig(over.env || process.env);
  const log = over.log || logger("gateway");
  const store = over.store || new Store(cfg.store.path);
  const audit = new Audit(store),
    registry = new ServiceRegistry(cfg),
    fetchFn = over.fetchFn || fetch;
  const box = new SecretBox(cfg.secrets.atRestKey),
    metrics = new Metrics(),
    handoffs = new Map();
  const sso = new Sso({ cfg, store, audit, log, registry, fetchFn });
  const abuse = new AbuseGuard(cfg),
    stepup = new StepUp(cfg),
    signer = loadSigner(cfg.auditExport.signingKey),
    baseEnv = over.env || process.env;
  const agents = cfg.proxy.keepAlive
    ? {
        vbl: new http.Agent({
          keepAlive: true,
          maxSockets: cfg.proxy.maxSockets,
          maxFreeSockets: 16,
        }),
        vtl: new http.Agent({
          keepAlive: true,
          maxSockets: cfg.proxy.maxSockets,
          maxFreeSockets: 16,
        }),
      }
    : {}; // INT-170
  const bus = new EventBus({ cfg, store, audit, log, fetchFn, clock: over.clock, box });
  const poller = new VtlPoller({ cfg, store, bus, audit, log, registry, fetchFn });
  const publisher = new VblPublisher({ cfg, store, bus, audit, log, sso, metrics });
  bus.afterAccept = (env) => applyLifecycle(store, audit, sso, env);
  bus.onReject = (why) => metrics.inc("mau_event_rejected_total", { reason: rejectLabel(why) });
  const notifier = new NotificationBridge({ cfg, store, bus, audit, sso, log, metrics }),
    enricher = new WebhookEnricher({ cfg, publisher, audit, log, metrics }),
    oidc = new OidcClient({ cfg, store, audit, fetchFn, now: over.clock });
  const health = new HealthMonitor({ registry, cfg, log, audit, fetchFn });
  const loginIp = makeLimiter(cfg, store, "login_ip", cfg.limits.loginPerMin),
    loginUser = makeLimiter(cfg, store, "login_user", cfg.limits.loginPerMin),
    api = makeLimiter(cfg, store, "api", cfg.limits.apiPerMin),
    ingest = makeLimiter(cfg, store, "ingest", cfg.limits.ingestPerMin),
    instIngest = makeLimiter(
      cfg,
      store,
      "ingest_institution",
      cfg.abuse.institutionIngestPerMin || 1,
    );
  Object.assign(loginIp, { label: "login" });
  Object.assign(loginUser, { label: "login" });
  Object.assign(api, { label: "api" });
  Object.assign(ingest, { label: "ingest" });
  Object.assign(instIngest, { label: "institution" });
  const limiters = { login: loginIp, loginUser, api, ingest, institution: instIngest };
  let chainCache = { at: 0, ok: true };
  const startedAt = Date.now(),
    sockets = new Set();
  const ended = (req, res) => {
    const t = bearer(req);
    if (t && sso.isVtlRevoked(t)) {
      sendJson(res, 401, { error: "session ended", code: "session_ended" });
      return true;
    }
    return false;
  }; // INT-134: a suspended or signed-out token is refused at the gateway for the VBL side too

  const clientIp = (req) =>
    (cfg.gateway.trustProxy && req.headers["x-forwarded-for"]
      ? String(req.headers["x-forwarded-for"]).split(",")[0].trim()
      : req.socket.remoteAddress) || "unknown";
  const sendJson = (res, status, body, extra = {}) => {
    const b = JSON.stringify(body);
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(b),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
      "Cross-Origin-Resource-Policy": "same-origin",
      ...extra,
    });
    res.end(b);
  };
  // INT-163: per-class size cap (req.maxBytes, set by the integration router) and a deadline for the whole body (slow-request protection)
  const readBody = (req) =>
    new Promise((ok, no) => {
      const chunks = [],
        cap = Math.min(cfg.gateway.maxBody, req.maxBytes || cfg.gateway.maxBody);
      let n = 0,
        done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        metrics.inc("mau_abuse_refused_total", { kind: "slow_body" });
        no(new HttpError(408, "request body not received in time", { code: "body_timeout" }));
        req.res?.once("finish", () => req.socket.destroy());
      }, cfg.abuse.bodyTimeoutMs);
      timer.unref?.();
      req.on("data", (c) => {
        if (done) return;
        n += c.length;
        if (n > cap) {
          done = true;
          clearTimeout(timer);
          metrics.inc("mau_abuse_refused_total", { kind: "too_large" });
          no(new HttpError(413, "payload too large", { limit_bytes: cap }));
          req.res?.once("finish", () => req.socket.destroy());
        } else chunks.push(c);
      });
      req.on("end", () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        ok(Buffer.concat(chunks).toString("utf8"));
      });
      req.on("error", (e) => {
        clearTimeout(timer);
        if (!done) {
          done = true;
          no(e);
        }
      });
    });
  const parseJson = (t) => {
    try {
      return t ? JSON.parse(t) : {};
    } catch {
      throw new HttpError(400, "body must be valid JSON");
    }
  };
  const bearer = (req) => {
    const h = req.headers.authorization || "";
    return h.startsWith("Bearer ") ? h.slice(7).trim() : null;
  };
  const limit = (rl, key, res) => {
    const r = rl.take(key);
    if (!r.ok) {
      metrics.inc("mau_rate_limited_total", { limiter: rl.label || "other" });
      sendJson(
        res,
        429,
        { error: "too many requests", code: "rate_limited", retry_after: r.retryAfterSec },
        { "Retry-After": String(r.retryAfterSec) },
      );
      return false;
    }
    return true;
  };
  const validated = (schema, body) => {
    const r = check(schema, body);
    if (!r.ok) throw new HttpError(400, "request body invalid", { errors: r.errors });
    return body;
  };

  // ---- reverse proxy ------------------------------------------------------------------------------------------
  function proxy(req, res, service, upstreamPath, { injectShell = false } = {}) {
    const base = new URL(service === "vbl" ? cfg.vbl.url : cfg.vtl.url),
      ip = clientIp(req),
      rid = req.rid || randomUUID();
    const headers = {};
    for (const [k, v] of Object.entries(req.headers))
      if (
        !HOP.has(k) &&
        k !== "accept-encoding" &&
        k !== "x-forwarded-for" &&
        k !== "x-forwarded-proto" &&
        k !== "x-forwarded-host"
      )
        headers[k] = v;
    headers["x-forwarded-for"] = ip;
    headers["x-forwarded-proto"] = cfg.gateway.publicUrl.startsWith("https")
      ? "https"
      : req.headers["x-forwarded-proto"] || "http";
    headers["x-forwarded-host"] = req.headers.host || "";
    headers["x-request-id"] = rid;
    headers.host = base.host;
    const retryable = (req.method === "GET" || req.method === "HEAD") && !!agents[service]; // INT-170: a pooled socket the lab has just closed is retried once on a fresh connection (idempotent requests only)
    const up = http.request(
      {
        hostname: base.hostname,
        port: base.port,
        path: upstreamPath,
        method: req.method,
        headers,
        timeout: cfg.gateway.requestTimeoutMs,
        ...(agents[service] && !req.agentOff ? { agent: agents[service] } : { agent: false }),
      },
      (ur) => {
        const h = {};
        for (const [k, v] of Object.entries(ur.headers)) if (!HOP.has(k)) h[k] = v;
        h["x-request-id"] = rid;
        registry.mark(service, true, {});
        const html =
          injectShell &&
          cfg.gateway.injectShell &&
          /text\/html/i.test(ur.headers["content-type"] || "") &&
          ur.statusCode === 200;
        if (!html) {
          res.writeHead(ur.statusCode, h);
          ur.pipe(res);
          return;
        }
        const chunks = [];
        ur.on("data", (c) => chunks.push(c));
        ur.on("end", () => {
          let t = Buffer.concat(chunks).toString("utf8");
          t = /<\/head>/i.test(t) ? t.replace(/<\/head>/i, `${INJECT}</head>`) : t + INJECT;
          delete h["content-length"];
          delete h.etag;
          h["content-length"] = Buffer.byteLength(t);
          res.writeHead(200, h);
          res.end(t);
        });
      },
    );
    const dead = (e) => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (retryable && (e.code === "ECONNRESET" || e.code === "EPIPE") && !req.__retried) {
        req.__retried = true;
        return proxy(Object.assign(req, { agentOff: true }), res, service, upstreamPath, {
          injectShell,
        });
      }
      const code = e.code || e.name;
      registry.mark(service, false, { error: code });
      audit.record("gateway", "proxy.unavailable", service, {
        path: upstreamPath.split("?")[0],
        error: code,
      });
      log.warn("upstream unavailable", { service, error: code });
      if (
        /text\/html/i.test(req.headers.accept || "") &&
        !upstreamPath.includes("/api/") &&
        req.method === "GET"
      ) {
        const b = outagePage(service);
        res.writeHead(503, {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Length": Buffer.byteLength(b),
          "Retry-After": "5",
          "Cache-Control": "no-store",
          "Content-Security-Policy": OUTAGE_CSP,
          "X-Content-Type-Options": "nosniff",
          "X-Frame-Options": "DENY",
        });
        res.end(b);
        return;
      } // INT-141: browsers get a friendly page; API clients keep the JSON 503
      sendJson(
        res,
        503,
        {
          error: `${service.toUpperCase()} is currently unavailable`,
          code: "service_unavailable",
          service,
          other_services_unaffected: true,
        },
        { "Retry-After": "5" },
      );
    };
    up.on("timeout", () => up.destroy(Object.assign(new Error("timeout"), { code: "ETIMEDOUT" })));
    up.on("error", dead);
    req.on("aborted", () => up.destroy());
    if (retryable || req.__retried) up.end();
    else req.pipe(up);
  }
  function upgrade(req, socket, head) {
    const u = new URL(req.url, "http://x");
    if (!(u.pathname === "/vtl" || u.pathname.startsWith("/vtl/"))) return socket.destroy();
    const tok = u.searchParams.get("token") || "";
    if (tok && sso.isVtlRevoked(tok)) {
      socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      return;
    }
    const base = new URL(cfg.vtl.url),
      up = net.connect(+base.port, base.hostname, () => {
        const lines = [`${req.method} ${req.url} HTTP/1.1`];
        for (let i = 0; i < req.rawHeaders.length; i += 2)
          if (req.rawHeaders[i].toLowerCase() !== "host")
            lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
        lines.push(`Host: ${base.host}`, "", "");
        up.write(lines.join("\r\n"));
        if (head?.length) up.write(head);
        up.pipe(socket);
        socket.pipe(up);
      });
    up.on("error", () =>
      socket.end("HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n"),
    );
    socket.on("error", () => up.destroy());
    socket.on("close", () => up.destroy());
  }

  // ---- static platform pages ----------------------------------------------------------------------------------
  function serveStatic(res, rel) {
    const clean = normalize(rel).replace(/^(\.\.[/\\])+/, ""),
      full = join(PUBLIC, clean);
    if (!full.startsWith(PUBLIC) || !existsSync(full) || statSync(full).isDirectory())
      return sendJson(res, 404, { error: "not found" });
    const type = MIME[extname(full)] || "application/octet-stream",
      body = readFileSync(full);
    res.writeHead(200, {
      "Content-Type": type,
      "Content-Length": body.length,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      ...(type.startsWith("text/html")
        ? {
            "Content-Security-Policy": GATEWAY_CSP,
            "X-Frame-Options": "DENY",
            "Cross-Origin-Opener-Policy": "same-origin",
            "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
          }
        : {}),
    });
    res.end(body);
  }

  // The Virtual Technology Lab's own interface: served here, with only the API calls it needs allowed through (see vtl-ui.mjs).
  const vtlUi = createVtlUi({
    base: cfg.vtl.base,
    mime: MIME,
    csp: GATEWAY_CSP.replace(/frame-ancestors [^;]+/, "frame-ancestors 'self'"),
    inject: INJECT,
  });
  async function vtlServices(req, res) {
    // the service list is filtered: system jobs, developer tools and developer-only fields never reach a browser
    let r;
    try {
      r = await fetch(new URL(`${cfg.vtl.base}/api/v1/services`, cfg.vtl.url), {
        headers: { authorization: req.headers.authorization || "" },
        signal: AbortSignal.timeout(cfg.gateway.requestTimeoutMs),
      });
    } catch {
      return sendJson(
        res,
        503,
        { error: "VTL is currently unavailable", code: "service_unavailable", service: "vtl" },
        { "Retry-After": "5" },
      );
    }
    const text = await r.text();
    if (!r.ok) {
      res.writeHead(r.status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
      return res.end(text);
    }
    return sendJson(res, 200, vtlUi.filterServices(JSON.parse(text)), {
      "Cache-Control": "no-store",
    });
  }
  const vtlUp = async () => {
    try {
      return (
        await fetch(new URL(`${cfg.vtl.base}/api/v1/health`, cfg.vtl.url), {
          signal: AbortSignal.timeout(1500),
        })
      ).ok;
    } catch {
      return false;
    }
  };
  /** The role a caller claims. Read, not trusted: a forged token is refused by the lab itself on every path, so a spoofed role gains nothing. */
  const claimedVtlRole = (req) => {
    try {
      const seg = bearer(req).split(".");
      return (
        JSON.parse(Buffer.from(seg.length === 3 ? seg[1] : seg[0], "base64url").toString()).role ||
        null
      );
    } catch {
      return null;
    }
  };
  /** Browser traffic to the lab's API. `rel` is the path after /api/v1.
   *  The browser door (/vtl/api/*) lets through only what the interface uses. The documented API alias (/api/v1/vtl/*) keeps its
   *  full contract for trainers and administrators, and is as strict as the browser door for everyone else. */
  function vtlApi(req, res, rel, url, upstream, door) {
    if (sso.isVtlRevoked(bearer(req))) return sendJson(res, 401, { error: "session ended" });
    const integrator = door === "alias" && ["trainer", "admin"].includes(claimedVtlRole(req));
    if (!integrator) {
      const no = vtlUi.guard(rel, req.method);
      if (no) {
        audit.record("gateway", "vtl.api_refused", null, {
          path: rel.slice(0, 80),
          method: req.method,
          door,
        });
        return sendJson(res, no.status, { error: no.error });
      }
      if (req.method === "GET" && rel.replace(/\/+$/, "") === "/services")
        return vtlServices(req, res);
    }
    return proxy(req, res, "vtl", upstream);
  }

  function envInfo(p) {
    // INT-015: which labs apply is driven by registered unit references, not hard-coded
    const prog = p.identity.programme_id,
      units = store
        .all(
          "SELECT payload FROM records WHERE kind='reference' AND institution_code=?",
          p.institution_code,
        )
        .map((r) => JSON.parse(r.payload))
        .filter((u) => u.programme_code === prog && Array.isArray(u.labs));
    const vtlOk = !!vtlRoleFor(p.role, p.identity.vtl_role_override),
      hasRefs = units.length > 0,
      labs = {
        vbl: !hasRefs || units.some((u) => u.labs.includes("vbl")),
        vtl: vtlOk && (!hasRefs || units.some((u) => u.labs.includes("vtl"))),
      };
    return {
      programme_id: prog || null,
      basis: hasRefs
        ? "registered unit references"
        : "no unit references registered yet: role-based access only",
      labs: {
        vbl: { available: labs.vbl, url: "/app" },
        vtl: {
          available: labs.vtl,
          url: "/vtl/",
          reason: vtlOk ? undefined : "role not mapped to VTL",
        },
      },
      units: units.map((u) => ({ code: u.code, title: u.title, labs: u.labs })),
      services: health.report().services,
    };
  }
  const labHosts = () => {
    const h = cfg.hosts;
    if (!h.vbl && !h.vtl) return null;
    const o = (x) => (x ? `${h.scheme}://${x}${h.port ? ":" + h.port : ""}` : null);
    return { vbl: o(h.vbl), vtl: o(h.vtl) };
  };
  const archiveDir = () =>
    cfg.auditExport.archiveDir || join(dirname(cfg.store.path), "audit-archive");
  const needSigner = () => {
    if (!signer)
      throw new HttpError(409, "no audit signing key is configured (MAU_AUDIT_SIGNING_KEY)", {
        code: "signing_key_missing",
      });
    return signer;
  };
  const auditChainOk = () => {
    const t = Date.now();
    if (t - chainCache.at > cfg.auditCheckTtlSec * 1000)
      chainCache = { at: t, ok: audit.verify().ok };
    return chainCache.ok;
  };

  // ---- integration API ----------------------------------------------------------------------------------------
  async function integration(req, res, path, url) {
    const ip = clientIp(req),
      m = req.method,
      seg = path.split("/").filter(Boolean); // seg[0..] after /api/v1/integration
    req.maxBytes = abuse.maxBytes(path, m);
    if (!limit(api, ip, res)) return;
    if (seg.length === 0 && m === "GET")
      return sendJson(res, 200, {
        name: "MAU integration services",
        contract_version: CONTRACT_VERSION,
        endpoints: [
          "auth/login",
          "auth/refresh",
          "auth/logout",
          "auth/session",
          "me",
          "identities",
          "provision/vtl",
          "practice/environments",
          "roles",
          "contracts",
          "events",
          "events/ack",
          "subscriptions",
          "dead-letters",
          "ingest/vbl",
          "ingest/vbl-secret",
          "data/{kind}",
          "services",
          "audit",
          "audit/verify",
          "auth/mode",
          "auth/portal-sso",
          "auth/handoff",
          "auth/handoff/redeem",
          "results/mine",
          "competencies/lookup",
          "publishers/vbl",
          "poller/vtl",
          "secrets/inspect",
          "auth/step-up",
          "auth/oidc/start",
          "auth/oidc/callback",
          "me/dashboard",
          "me/timeline",
          "me/timetable.ics",
          "search",
          "staff/worklist",
          "links/resolve",
          "links/unit/{code}",
          "notifications/pull",
          "sessions",
          "sessions/revoke",
          "admin/reload",
          "subjects/{id}/export",
          "subjects/{id}/erase",
          "audit/export",
          "audit/archive",
          "audit/public-key",
          "roles/table",
        ],
      });
    const p0 = seg[0],
      p1 = seg[1];
    // -- authentication
    if (p0 === "auth") {
      if (p1 === "login" && m === "POST") {
        if (cfg.loginMode === "portal")
          throw new HttpError(403, "sign-in is handled by the portal", {
            code: "login_retired",
            portal_login_url: cfg.portalLoginUrl || undefined,
          }); // INT-135
        if (cfg.notice.enforce && req.headers["x-mau-notice"] !== cfg.notice.version)
          throw new HttpError(428, "the privacy notice must be accepted before sign-in", {
            code: "notice_required",
            notice_version: cfg.notice.version,
          }); // INT-158
        const b = validated(loginSchema, parseJson(await readBody(req)));
        if (
          !limit(loginIp, `ip:${ip}`, res) ||
          !limit(loginUser, `u:${b.email.toLowerCase()}`, res)
        )
          return;
        try {
          const out = await sso.login(b, ip);
          if (cfg.notice.text && req.headers["x-mau-notice"] === cfg.notice.version)
            audit.record(out.unified.unified_id, "notice.accepted", null, {
              version: cfg.notice.version,
            });
          if (cfg.pullVblNotifications && !out.vbl.limited)
            notifier
              .pull(out.vbl.token, {
                unified_id: out.unified.unified_id,
                institution_code: out.unified.institution_code,
              })
              .catch((e) => log.warn("notification pull failed", { error: e.message })); // INT-160: never delays or fails the sign-in
          return sendJson(res, 200, out);
        } catch (e) {
          if (e instanceof HttpError)
            return sendJson(res, e.status, { error: e.message, ...e.extra });
          throw e;
        }
      }
      if (p1 === "refresh" && m === "POST") {
        if (!limit(loginIp, `ip:${ip}`, res)) return;
        const t = bearer(req);
        if (!t) throw new HttpError(401, "missing bearer token");
        return sendJson(res, 200, await sso.refresh(t, ip));
      }
      if (p1 === "logout" && m === "POST") {
        const out = await sso.logout(bearer(req), req.headers["x-vtl-token"] || null);
        return sendJson(res, 200, out);
      }
      if (p1 === "session" && m === "GET") {
        const p = await sso.principal(bearer(req)),
          vt = req.headers["x-vtl-token"] || null;
        return sendJson(res, 200, {
          unified_id: p.unified_id,
          role: p.role,
          institution_code: p.institution_code,
          limited: p.limited,
          vbl: "valid",
          vtl: vt ? (sso.isVtlRevoked(vt) ? "revoked" : "not_revoked") : "none",
          vtl_role_allowed: vtlRoleFor(p.role, p.identity.vtl_role_override),
          vbl_expires_at: iso(sso.tokenExpExact(bearer(req))),
          vtl_expires_at: iso(vt ? sso.tokenExpExact(vt) : null),
        });
      }
      if (p1 === "mode" && m === "GET")
        return sendJson(res, 200, {
          login_mode: cfg.loginMode,
          portal_login_url: cfg.portalLoginUrl || null,
          environment: cfg.env,
          oidc: oidc.enabled,
          step_up: stepup.enabled,
          notice: cfg.notice.text
            ? { version: cfg.notice.version, text: cfg.notice.text, enforce: cfg.notice.enforce }
            : null,
          lab_hosts: labHosts(),
        });
      if (p1 === "step-up" && m === "POST") {
        // INT-162: re-prove the password (and MFA code) to get a short-lived grant for dangerous admin actions
        if (!stepup.enabled)
          throw new HttpError(404, "step-up is not enabled on this gateway", {
            code: "stepup_disabled",
          });
        const pr = sso.requireAdmin(await sso.principal(bearer(req)));
        if (!limit(loginUser, `su:${pr.unified_id}`, res) || !limit(loginIp, `ip:${ip}`, res))
          return;
        const b = validated(loginSchema, parseJson(await readBody(req))),
          r = await sso.call("vbl", "/api/v1/auth/login", {
            method: "POST",
            body: b.code
              ? { email: b.email, password: b.password, code: b.code }
              : { email: b.email, password: b.password },
            headers: { "X-Forwarded-For": ip },
          });
        let same = false;
        if (r.status === 200 && r.json?.token) {
          try {
            const q = await sso.principal(r.json.token);
            same = q.unified_id === pr.unified_id && !q.limited;
          } catch {
            same = false;
          }
          await sso
            .call("vbl", "/api/v1/auth/logout", { method: "POST", token: r.json.token })
            .catch(() => {});
          sso.forget(r.json.token);
        }
        if (!same) {
          metrics.inc("mau_step_up_total", { outcome: "denied" });
          audit.record(pr.unified_id, "stepup.denied", pr.unified_id, { ip });
          throw new HttpError(r.status === 200 ? 403 : 401, "re-authentication failed");
        }
        metrics.inc("mau_step_up_total", { outcome: "granted" });
        audit.record(pr.unified_id, "stepup.granted", pr.unified_id, {
          ttl_sec: cfg.stepup.ttlSec,
        });
        return sendJson(res, 200, stepup.issue(pr.unified_id));
      }
      if (p1 === "oidc" && seg[2] === "start" && m === "GET") {
        // INT-190
        if (!limit(loginIp, `ip:${ip}`, res)) return;
        const to = await oidc.start(url.searchParams.get("return_to"));
        res.writeHead(302, {
          Location: to,
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        });
        return res.end();
      }
      if (p1 === "oidc" && seg[2] === "callback" && m === "GET") {
        if (!limit(loginIp, `ip:${ip}`, res)) return;
        try {
          const r = await oidc.callback({
            code: url.searchParams.get("code"),
            state: url.searchParams.get("state"),
            error: url.searchParams.get("error"),
          });
          metrics.inc("mau_oidc_logins_total", { outcome: "ok" });
          res.writeHead(302, {
            Location: `/platform/#assertion=${encodeURIComponent(r.assertion)}`,
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
          });
          return res.end();
        } catch (e) {
          metrics.inc("mau_oidc_logins_total", { outcome: "refused" });
          throw e;
        }
      }
      if (p1 === "portal-sso" && m === "POST") {
        // INT-135: portal-issued sign-in
        if (cfg.loginMode === "gateway")
          throw new HttpError(403, "portal sign-in is not enabled on this gateway", {
            code: "portal_login_disabled",
          });
        if (!limit(loginIp, `ip:${ip}`, res)) return;
        const b = parseJson(await readBody(req));
        if (typeof b.assertion !== "string" || b.assertion.length > 4096)
          throw new HttpError(400, "assertion (string) required");
        return sendJson(res, 200, await portalLogin(sso, b.assertion, ip));
      }
      if (p1 === "handoff" && !seg[2] && m === "POST") {
        // INT-142: "continue in a new tab": one-time, short-lived, in-memory code; tokens are never put in a URL
        const t = bearer(req),
          pr = await sso.principal(t);
        if (pr.limited) throw new HttpError(403, "complete MFA enrolment first");
        const vt = req.headers["x-vtl-token"] || null;
        if (vt && sso.isVtlRevoked(vt)) throw new HttpError(401, "VTL session ended");
        if (!limit(loginIp, `ho:${ip}`, res)) return;
        const now = Date.now();
        for (const [k, v] of handoffs) if (v.exp < now) handoffs.delete(k);
        if (handoffs.size >= 1000) throw new HttpError(429, "too many pending hand-offs");
        const code = randomBytes(24).toString("base64url");
        handoffs.set(sha256(code), {
          vbl: t,
          vtl: vt,
          uid: pr.unified_id,
          exp: now + cfg.handoffTtlSec * 1000,
        });
        audit.record(pr.unified_id, "session.handoff_issued", pr.unified_id, {});
        return sendJson(res, 200, { code, expires_in: cfg.handoffTtlSec });
      }
      if (p1 === "handoff" && seg[2] === "redeem" && m === "POST") {
        if (!limit(loginIp, `ho:${ip}`, res)) return;
        const b = parseJson(await readBody(req)),
          key = sha256(String(b.code || "")),
          e = handoffs.get(key);
        handoffs.delete(key); // single use whether or not it was valid in time
        if (!e || e.exp < Date.now())
          throw new HttpError(410, "hand-off code is invalid, expired or already used", {
            code: "handoff_invalid",
          });
        try {
          await sso.principal(e.vbl);
        } catch {
          throw new HttpError(401, "session ended before the hand-off was used");
        }
        if (e.vtl && sso.isVtlRevoked(e.vtl)) e.vtl = null;
        audit.record(e.uid, "session.handoff_redeemed", e.uid, { ip });
        return sendJson(res, 200, { vbl_token: e.vbl, vtl_token: e.vtl });
      }
      throw new HttpError(404, "unknown auth route");
    }
    // -- source-signed ingest of events (service to service)
    if (p0 === "events" && m === "POST" && !p1) {
      const source = String(req.headers["x-mau-source"] || "");
      if (!SOURCE_MATRIX[source]) throw new HttpError(401, "unknown or missing X-Mau-Source");
      try {
        abuse.assertSourceAllowed(source, clientIp(req));
      } catch (e) {
        metrics.inc("mau_abuse_refused_total", { kind: "source_address" });
        audit.record(`source:${source}`, "event.source_address_refused", null, {
          ip: clientIp(req),
        });
        throw e;
      } // INT-163: before the body is even read
      const raw = await readBody(req);
      if (!limit(ingest, `src:${source}`, res)) return;
      bus.verifySource(source, req.headers, raw);
      const env = parseJson(raw);
      if (env.source !== source)
        throw new HttpError(403, "envelope source does not match the authenticated source");
      if (
        cfg.abuse.institutionIngestPerMin > 0 &&
        typeof env.institution_code === "string" &&
        !limit(instIngest, `inst:${env.institution_code}`, res)
      )
        return;
      const r = bus.publish(env, `source:${source}`);
      return sendJson(res, r.duplicate ? 200 : 202, r);
    }
    if (p0 === "ingest" && p1 === "vbl" && m === "POST") {
      // VBL webhook subscription (X-VBL-Signature: t=..,v1=..); VBL generates the secret per subscription
      try {
        abuse.assertSourceAllowed("vbl", clientIp(req));
      } catch (e) {
        metrics.inc("mau_abuse_refused_total", { kind: "source_address" });
        throw e;
      }
      const raw = await readBody(req),
        sig = String(req.headers["x-vbl-signature"] || ""),
        t = /t=(\d+)/.exec(sig)?.[1],
        v1 = /v1=([a-f0-9]+)/.exec(sig)?.[1];
      if (!limit(ingest, "src:vbl-webhook", res)) return;
      let ev;
      try {
        ev = JSON.parse(raw);
      } catch {
        throw new HttpError(400, "body must be valid JSON");
      } // parsed ONLY to choose which secret to verify with; nothing is stored before the signature checks out
      const ws = store.get(
          "SELECT secret, institution_code FROM webhook_secrets WHERE institution_id=?",
          String(ev.institution_id || ""),
        ),
        secrets = [ws ? box.open(ws.secret) : undefined, cfg.secrets.vblWebhook].filter(Boolean);
      if (
        !t ||
        !v1 ||
        Math.abs(Date.now() / 1000 - +t) > cfg.bus.replayWindowSec ||
        !secrets.some((sec) => safeEq(hmacHex(sec, `${t}.${raw}`), v1))
      ) {
        audit.record("source:vbl", "webhook.rejected", null, { ip });
        throw new HttpError(401, "webhook signature rejected");
      }
      const eid = String(req.headers["x-vbl-event-id"] || ev.id || "");
      if (!eid) throw new HttpError(400, "event id missing");
      const r = store.run(
        "INSERT OR IGNORE INTO records(kind,rkey,institution_code,unified_id,source,payload,created_at) VALUES ('vbl_webhook',?,?,NULL,'vbl',?,?)",
        eid,
        ws?.institution_code || "UNMAPPED",
        raw,
        new Date().toISOString(),
      );
      if (r.changes) {
        audit.record("source:vbl", "webhook.accepted", eid, { type: ev.type });
        enricher.onWebhook(ev, ws?.institution_code);
      } // INT-159
      return sendJson(res, r.changes ? 202 : 200, {
        accepted: !!r.changes,
        duplicate: !r.changes,
        event_id: eid,
        enrichment: r.changes && enricher.enabled && enricher.relevant(ev) ? "queued" : "none",
      });
    }
    if (p0 === "ingest" && p1 === "vbl-secret" && m === "PUT") {
      // register the secret VBL returned when the webhook subscription was created (shown once by VBL)
      const pr = await sso.principal(bearer(req));
      if (!INTEGRATION_ROOT.has(pr.role) || pr.limited)
        throw new HttpError(403, "platform administrator required");
      stepup.require(req, pr);
      const b = parseJson(await readBody(req));
      if (
        typeof b.institution_id !== "string" ||
        typeof b.institution_code !== "string" ||
        typeof b.secret !== "string" ||
        b.secret.length < 16
      )
        throw new HttpError(
          400,
          "institution_id, institution_code and secret (16+ chars) required",
        );
      store.run(
        "INSERT INTO webhook_secrets(institution_id,institution_code,secret,updated_at) VALUES (?,?,?,?) ON CONFLICT(institution_id) DO UPDATE SET secret=excluded.secret, institution_code=excluded.institution_code, updated_at=excluded.updated_at",
        b.institution_id,
        b.institution_code,
        box.seal(b.secret),
        new Date().toISOString(),
      );
      audit.record(pr.unified_id, "webhook.secret_registered", b.institution_id);
      return sendJson(res, 200, { registered: b.institution_id });
    }
    if (p0 === "data" && p1 === "vtl-events" && m === "GET") {
      const pr = sso.requireAdmin(await sso.principal(bearer(req)));
      const w = pr.role === "platform_admin" ? ["1=1"] : ["institution_code=?"],
        a = pr.role === "platform_admin" ? [] : [pr.institution_code];
      return sendJson(res, 200, {
        items: store
          .all(
            `SELECT rkey, institution_code, payload, created_at FROM records WHERE kind='vtl_event' AND ${w.join(" AND ")} ORDER BY id DESC LIMIT 200`,
            ...a,
          )
          .map((r) => ({ event_id: r.rkey, event: JSON.parse(r.payload) })),
      });
    }
    if (p0 === "data" && p1 === "vbl-webhooks" && m === "GET") {
      const pr = sso.requireAdmin(await sso.principal(bearer(req)));
      const w = pr.role === "platform_admin" ? ["1=1"] : ["institution_code=?"],
        a = pr.role === "platform_admin" ? [] : [pr.institution_code];
      return sendJson(res, 200, {
        items: store
          .all(
            `SELECT rkey, institution_code, payload, created_at FROM records WHERE kind='vbl_webhook' AND ${w.join(" AND ")} ORDER BY id DESC LIMIT 200`,
            ...a,
          )
          .map((r) => ({
            event_id: r.rkey,
            received_at: r.created_at,
            event: JSON.parse(r.payload),
          })),
      });
    }
    // -- everything below needs an authenticated VBL principal
    if (p0 === "contracts" && m === "GET") {
      if (!p1)
        return sendJson(res, 200, { version: CONTRACT_VERSION, contracts: Object.keys(CONTRACTS) });
      if (!CONTRACTS[p1]) throw new HttpError(404, "unknown contract");
      return sendJson(res, 200, {
        $schema: "http://json-schema.org/draft-07/schema#",
        ...CONTRACTS[p1],
      });
    }
    if (p0 === "roles" && p1 === "table" && m === "GET")
      return sendJson(res, 200, {
        rows: ROLE_ROWS,
        maps: buildRoleMaps(cfg.roleMap),
        overrides_active: Object.keys(cfg.roleMap).length,
      }); // INT-192
    if (p0 === "roles" && m === "GET")
      return sendJson(res, 200, {
        default: "deny",
        vbl_to_neutral: NEUTRAL,
        vbl_to_vtl: VBL_TO_VTL,
        portal_to_vbl: PORTAL_TO_VBL,
        note: "institution_admin does NOT map to VTL admin; VTL admin needs platform_admin or an audited per-identity override.",
      });
    if (p0 === "services" && m === "GET") {
      await Promise.all(
        Object.values(registry.services)
          .filter((x) => x.state !== "up")
          .map((x) => health.probe(x.name)),
      );
      return sendJson(res, 200, health.report());
    }
    const p = await sso.principal(bearer(req));
    if (p0 === "me" && p1) {
      // INT-149..152: unified learner views
      if (p.limited) throw new HttpError(403, "complete MFA enrolment first");
      if (p1 === "dashboard" && m === "GET")
        return sendJson(
          res,
          200,
          dashboard(store, p, {
            labs: envInfo(p).labs,
            services: Object.fromEntries(
              Object.entries(health.report().services).map(([k, v]) => [k, v.state]),
            ),
          }),
        );
      if (p1 === "timeline" && m === "GET")
        return sendJson(res, 200, {
          items: timeline(store, p, {
            limit: url.searchParams.get("limit") ?? 50,
            before: url.searchParams.get("before"),
            kinds: url.searchParams.get("kinds"),
          }),
        });
      if (p1 === "timetable.ics" && m === "GET") {
        const b = timetableIcs(store, p);
        res.writeHead(200, {
          "Content-Type": "text/calendar; charset=utf-8",
          "Content-Disposition": 'attachment; filename="mau-timetable.ics"',
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        return res.end(b);
      }
      throw new HttpError(404, "unknown route");
    }
    if (p0 === "me")
      return sendJson(res, 200, {
        unified_id: p.unified_id,
        role: p.role,
        institution_code: p.institution_code,
        limited: p.limited,
        identity: {
          registration_number: p.identity.registration_number,
          cohort_id: p.identity.cohort_id,
          programme_id: p.identity.programme_id,
          portal_user_id: p.identity.portal_user_id,
          account_status: p.identity.account_status,
        },
      });
    if (p.limited) throw new HttpError(403, "complete MFA enrolment first");
    if (p0 === "search" && m === "GET")
      return sendJson(res, 200, {
        q: url.searchParams.get("q"),
        items: search(store, p, url.searchParams.get("q"), {
          limit: url.searchParams.get("limit") ?? 30,
        }),
      }); // INT-151
    if (p0 === "staff" && p1 === "worklist" && m === "GET")
      return sendJson(
        res,
        200,
        worklist(store, p, { staleDays: +url.searchParams.get("stale_days") || 7 }),
      ); // INT-153
    if (p0 === "links" && m === "GET") {
      if (p1 === "resolve") {
        const q = Object.fromEntries(url.searchParams),
          r = resolveLink(q),
          hosts = labHosts(),
          o = hosts?.[r.lab];
        return sendJson(res, 200, { ...r, url: o ? o + r.path : r.path, needs_handoff: !!o });
      }
      if (p1 === "unit" && seg[2])
        return sendJson(res, 200, unitLinks(store, p, decodeURIComponent(seg[2])));
    } // INT-154
    if (p0 === "notifications" && p1 === "pull" && m === "POST") {
      const tok = bearer(req);
      if (!limit(api, `np:${p.unified_id}`, res)) return;
      return sendJson(res, 200, await notifier.pull(tok, p, { force: true }));
    } // INT-160
    if (p0 === "sessions") {
      // INT-166: see and end sessions (also reached through step-up)
      sso.requireAdmin(p);
      if (m === "GET") {
        const now = Math.floor(Date.now() / 1000),
          rows = store.all(
            "SELECT i.unified_id, i.lab, COUNT(*) AS n, MAX(i.exp) AS exp FROM issued_tokens i JOIN identities d ON d.unified_id=i.unified_id WHERE i.exp>? AND (?=1 OR d.institution_code=?) GROUP BY i.unified_id, i.lab ORDER BY exp DESC LIMIT 500",
            now,
            p.role === "platform_admin" ? 1 : 0,
            p.institution_code,
          );
        return sendJson(res, 200, {
          items: rows.map((r) => ({
            unified_id: r.unified_id,
            lab: r.lab,
            sessions: r.n,
            last_expiry: new Date(r.exp * 1000).toISOString(),
          })),
          revoked_pending_expiry: store.get("SELECT COUNT(*) n FROM revoked_tokens").n,
        });
      }
      if (p1 === "revoke" && m === "POST") {
        stepup.require(req, p);
        const b = parseJson(await readBody(req)),
          t = sso.identityById(String(b.unified_id || ""));
        if (!t || (p.role !== "platform_admin" && t.institution_code !== p.institution_code))
          throw new HttpError(404, "unknown identity");
        const n = sso.revokeAllFor(t.unified_id);
        audit.record(p.unified_id, "session.revoked_by_admin", t.unified_id, { sessions: n });
        return sendJson(res, 200, { revoked: n, unified_id: t.unified_id });
      }
    }
    if (p0 === "admin" && p1 === "reload" && m === "POST") {
      // INT-167
      if (!INTEGRATION_ROOT.has(p.role))
        throw new HttpError(403, "platform administrator required");
      stepup.require(req, p);
      const r = reload({});
      audit.record(p.unified_id, "config.reloaded", null, {
        changed: r.changed,
        restart_required: r.restart_required,
      });
      return sendJson(res, 200, r);
    }
    if (p0 === "subjects" && p1) {
      // INT-174 / INT-175
      sso.requireAdmin(p);
      const t = sso.identityById(p1);
      if (!t || (p.role !== "platform_admin" && t.institution_code !== p.institution_code))
        throw new HttpError(404, "unknown identity");
      if (seg[2] === "export" && m === "GET") {
        audit.record(p.unified_id, "subject.exported", t.unified_id, {});
        return sendJson(res, 200, subjectExport(store, t.unified_id));
      }
      if (seg[2] === "erase" && m === "POST") {
        if (!INTEGRATION_ROOT.has(p.role))
          throw new HttpError(403, "platform administrator required");
        stepup.require(req, p);
        const b = parseJson(await readBody(req));
        return sendJson(
          res,
          200,
          eraseSubject(store, audit, sso, {
            unified_id: t.unified_id,
            actor: p.unified_id,
            reason: b.reason,
          }),
        );
      }
    }
    if (p0 === "results" && p1 === "mine" && m === "GET") {
      // INT-143: official grades (portal) and lab/practice results are returned apart and labelled
      const rows = listRecords(store, p, "assessment", { unified_id: p.unified_id, limit: 200 }),
        pick = (r) => ({
          key: r.key,
          source: r.source,
          kind: r.data.result_kind,
          outcome: r.data.outcome ?? null,
          score: r.data.score ?? null,
          max_score: r.data.max_score ?? null,
          unit_ref: r.data.unit_ref ?? null,
          competency_ref: r.data.competency_ref ?? null,
          decided_at: r.data.decided_at ?? r.created_at,
        });
      return sendJson(res, 200, {
        official: rows.filter((r) => r.data.official).map(pick),
        lab: rows.filter((r) => !r.data.official).map(pick),
        note: "Only the main portal issues official results. Lab results, including assessor competency decisions made in a lab, are practice evidence until the portal records them.",
      });
    }
    if (p0 === "competencies" && p1 === "lookup" && m === "GET") {
      // INT-144: lab competency code -> portal competency code (portal-issued mapping wins; otherwise the provisional lab code is returned and flagged unofficial)
      const lab = url.searchParams.get("lab"),
        code = url.searchParams.get("code"),
        rows = listRecords(store, p, "competency", { limit: 500 })
          .map((r) => ({ ...r.data, _from: r.source }))
          .filter((d) => (!lab || d.source_system === lab) && (!code || d.source_code === code));
      const best = new Map();
      for (const d of rows) {
        const k = `${d.source_system}|${d.source_code}`,
          cur = best.get(k);
        if (!cur || (d._source === "portal" && cur._source !== "portal")) best.set(k, d);
      }
      const items = [...best.values()].map((d) => ({
        lab: d.source_system,
        lab_code: d.source_code,
        portal_code: d.competency_ref.code,
        title: d.competency_ref.title ?? null,
        unit_code: d.competency_ref.unit_code ?? null,
        official: d._source === "portal",
      }));
      if (code && lab)
        return sendJson(
          res,
          items.length ? 200 : 404,
          items[0] || { error: "no mapping registered for that code" },
        );
      return sendJson(res, 200, { items });
    }
    if (p0 === "publishers" && p1 === "vbl") {
      // INT-130..133: VBL publisher controls (platform administrator)
      if (!INTEGRATION_ROOT.has(p.role))
        throw new HttpError(403, "platform administrator required");
      if (m === "GET" && !seg[2])
        return sendJson(res, 200, {
          enabled: publisher.enabled,
          accounts_configured: publisher.accounts.length,
          interval_ms: cfg.publisher.vbl.intervalMs,
          stats: publisher.stats,
        });
      if (!publisher.accounts.length)
        throw new HttpError(
          409,
          "no VBL service accounts are configured (MAU_VBL_SERVICE_ACCOUNTS)",
        );
      if (seg[2] === "run" && m === "POST") {
        const r = await publisher.pollOnce();
        audit.record(p.unified_id, "publisher.run_requested", "vbl", { ok: r.ok });
        return sendJson(res, r.ok ? 200 : 502, r);
      }
      if (seg[2] === "backfill" && m === "POST") {
        const r = await publisher.backfill();
        audit.record(p.unified_id, "publisher.backfill_requested", "vbl", { ok: r.ok });
        return sendJson(res, r.ok ? 200 : 502, r);
      }
      if (seg[2] === "reconcile" && m === "GET")
        return sendJson(res, 200, await publisher.reconcile());
    }
    if (p0 === "poller" && p1 === "vtl") {
      // INT-136: VTL poller status, manual run, cursor repair (platform administrator)
      if (!INTEGRATION_ROOT.has(p.role))
        throw new HttpError(403, "platform administrator required");
      if (m === "GET" && !seg[2])
        return sendJson(res, 200, {
          enabled: cfg.bus.pollVtl,
          interval_ms: cfg.bus.pollIntervalMs,
          cursor: poller.cursor(),
          consecutive_failures: poller.failures,
          stats: poller.stats,
        });
      if (seg[2] === "run" && m === "POST") {
        const r = await poller.pollOnce();
        return sendJson(res, r.ok ? 200 : 502, r);
      }
      if (seg[2] === "cursor" && m === "PUT") {
        stepup.require(req, p);
      }
      if (seg[2] === "cursor" && m === "PUT")
        return sendJson(
          res,
          200,
          poller.repairCursor(parseJson(await readBody(req)).cursor, p.unified_id),
        );
    }
    if (p0 === "secrets" && p1 === "inspect" && m === "GET") {
      if (!INTEGRATION_ROOT.has(p.role))
        throw new HttpError(403, "platform administrator required");
      return sendJson(res, 200, { encryption_enabled: box.enabled, tables: inspectSecrets(store) });
    } // counts only, never values
    if (p0 === "identities") {
      sso.requireAdmin(p);
      if (m === "GET") {
        const where = p.role === "platform_admin" ? ["1=1"] : ["institution_code=?"],
          a = p.role === "platform_admin" ? [] : [p.institution_code];
        return sendJson(res, 200, {
          items: store.all(
            `SELECT unified_id,institution_code,role,vbl_user_id,vtl_user_id,portal_user_id,registration_number,cohort_id,programme_id,account_status,vtl_role_override,display_name FROM identities WHERE ${where.join(" AND ")} ORDER BY created_at LIMIT 500`,
            ...a,
          ),
        });
      }
      if (m === "PUT") {
        stepup.require(req, p);
        const b = validated(identityUpsert, parseJson(await readBody(req)));
        return sendJson(res, 200, await sso.upsertIdentity(bearer(req), b, ip));
      }
    }
    if (p0 === "provision" && p1 === "vtl" && m === "POST") {
      // push identities into VTL's existing signed roster route (AUT-105)
      sso.requireAdmin(p);
      const b = parseJson(await readBody(req)),
        ids = Array.isArray(b.unified_ids) ? b.unified_ids : null;
      if (!ids?.length || ids.length > 500)
        throw new HttpError(400, "unified_ids[] (1..500) required");
      const users = [];
      for (const id of ids) {
        const r = sso.identityById(id);
        if (!r || (p.role !== "platform_admin" && r.institution_code !== p.institution_code))
          throw new HttpError(404, `unknown identity ${id}`);
        const vr = vtlRoleFor(r.role, r.vtl_role_override);
        if (vr && r.account_status === "active")
          users.push({
            id: r.vtl_user_id || r.unified_id,
            name: r.display_name || r.unified_id,
            role: vr,
            cohort: r.cohort_id,
            programme: r.programme_id,
            institution: r.institution_code,
          });
      }
      const body = JSON.stringify({ users }),
        path = "/api/v1/portal/roster",
        ts = String(Math.floor(Date.now() / 1000));
      const out = await sso.call("vtl", `${cfg.vtl.base}${path}`, {
        method: "POST",
        body: { users },
        headers: {
          "X-VTL-Timestamp": ts,
          "X-VTL-Signature": hmacHex(cfg.secrets.vtlPortal, `${ts}.POST.${path}.${body}`),
        },
      });
      audit.record(p.unified_id, "provision.vtl", null, {
        count: users.length,
        status: out.status,
      });
      return sendJson(res, out.status === 200 ? 200 : 502, {
        requested: ids.length,
        eligible: users.length,
        vtl_status: out.status,
        vtl: out.json,
      });
    }
    if (p0 === "practice" && p1 === "environments" && m === "GET")
      return sendJson(res, 200, envInfo(p));
    if (p0 === "events") {
      if (!p1 && m === "GET")
        return sendJson(res, 200, { items: bus.list(p, Object.fromEntries(url.searchParams)) });
      if (p1 === "ack" && m === "POST") {
        sso.requireAdmin(p);
        const b = parseJson(await readBody(req));
        return sendJson(
          res,
          200,
          bus.ack(String(b.event_id), String(b.subscription), p.unified_id),
        );
      }
    }
    if (p0 === "subscriptions" && m === "GET") {
      if (!INTEGRATION_ROOT.has(p.role))
        throw new HttpError(403, "platform administrator required");
      return sendJson(res, 200, { items: bus.listSubscriptions() });
    }
    if (p0 === "subscriptions" && m === "POST") {
      if (!INTEGRATION_ROOT.has(p.role))
        throw new HttpError(403, "platform administrator required");
      stepup.require(req, p);
      return sendJson(
        res,
        201,
        bus.subscribe(validated(subSchema, parseJson(await readBody(req))), p.unified_id),
      );
    }
    if (p0 === "dead-letters") {
      sso.requireAdmin(p);
      if (m === "GET") return sendJson(res, 200, { items: bus.deadLetters(), stats: bus.stats() });
      if (p1 && seg[2] === "requeue" && m === "POST")
        return sendJson(res, 200, bus.requeue(+p1, p.unified_id));
    }
    if (p0 === "data" && p1 && m === "GET")
      return sendJson(res, 200, {
        kind: p1,
        items: listRecords(store, p, p1, Object.fromEntries(url.searchParams)),
      });
    if (p0 === "audit" && ["export", "archive", "public-key"].includes(p1)) {
      // INT-172 / INT-173
      if (!INTEGRATION_ROOT.has(p.role))
        throw new HttpError(403, "platform administrator required");
      if (p1 === "public-key" && m === "GET")
        return sendJson(res, 200, {
          key_id: needSigner().keyId,
          alg: "ed25519",
          public_key_pem: signer.publicKeyPem,
        });
      if (p1 === "export" && m === "GET") {
        const q = Object.fromEntries(url.searchParams);
        audit.record(p.unified_id, "audit.exported", null, {
          filter: {
            action: q.action,
            actor: q.actor,
            target: q.target,
            from_seq: q.from_seq,
            to_seq: q.to_seq,
          },
        });
        return sendJson(
          res,
          200,
          exportAudit(
            store,
            {
              fromSeq: q.from_seq,
              toSeq: q.to_seq,
              action: q.action,
              actor: q.actor,
              target: q.target,
              limit: q.limit,
            },
            needSigner(),
          ),
        );
      }
      if (p1 === "archive" && m === "POST") {
        stepup.require(req, p);
        const b = parseJson(await readBody(req));
        return sendJson(
          res,
          200,
          archiveAudit(store, audit, archiveDir(), needSigner(), {
            olderThanDays: b.older_than_days ?? 90,
            uptoSeq: b.upto_seq ?? null,
            actor: p.unified_id,
          }),
        );
      }
      if (p1 === "archive" && m === "GET")
        return sendJson(res, 200, verifyArchives(store, archiveDir(), needSigner().publicKeyPem));
    }
    if (p0 === "audit") {
      sso.requireAdmin(p);
      if (p.role !== "platform_admin") throw new HttpError(403, "platform administrator required");
      if (p1 === "verify") return sendJson(res, 200, audit.verify());
      return sendJson(res, 200, { items: audit.list(Object.fromEntries(url.searchParams)) });
    }
    throw new HttpError(404, "unknown integration route");
  }

  // ---- request dispatch ---------------------------------------------------------------------------------------
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://gateway"),
      path = url.pathname,
      started = Date.now();
    const given = req.headers["x-request-id"],
      rid = typeof given === "string" && RID.test(given) ? given : randomUUID(); // INT-168: a request id is accepted only in a safe shape, otherwise one is made
    req.rid = rid;
    req.res = res;
    res.setHeader("X-Request-Id", rid);
    res.on("finish", () => {
      metrics.observe(path, res.statusCode, (Date.now() - started) / 1000);
      if (cfg.logging.accessLog || process.env.MAU_ACCESS_LOG === "1")
        log.info("request", {
          rid,
          method: req.method,
          path,
          status: res.statusCode,
          ms: Date.now() - started,
          ip: sha256(clientIp(req)).slice(0, 12),
        });
    });
    try {
      if (path === "/health/live")
        return sendJson(res, 200, {
          status: "up",
          uptime_sec: Math.round((Date.now() - startedAt) / 1000),
        });
      const fresh = async () => {
        await Promise.all(
          Object.values(registry.services)
            .filter((x) => x.state !== "up")
            .map((x) => health.probe(x.name)),
        );
        return health.report();
      }; // re-check anything not currently up, so a stale "down" never outlives a recovery
      if (path === "/health/ready") {
        const r = await fresh(),
          ok = r.status !== "down";
        return sendJson(res, ok ? 200 : 503, r);
      }
      if (path === "/health/services") return sendJson(res, 200, await fresh());
      if (path === "/health/vbl" || path === "/health/vtl") {
        const s = await health.probe(path.slice(8));
        return sendJson(res, s.state === "up" ? 200 : 503, {
          service: s.name,
          state: s.state,
          latency_ms: s.latencyMs,
          error: s.lastError,
        });
      }
      if (path === "/health/integration")
        return sendJson(res, 200, {
          status: "up",
          store: store.get("SELECT COUNT(*) n FROM identities").n >= 0,
          audit_chain: audit.verify(),
          bus: bus.stats(),
        });
      if (path === "/metrics" && req.method === "GET") {
        // INT-129: Prometheus scrape. Bearer token if MAU_METRICS_TOKEN is set; production without a token = disabled.
        if (cfg.metrics.token) {
          if (!safeEq(bearer(req) || "", cfg.metrics.token))
            return sendJson(res, 401, { error: "metrics token required" });
        } else if (cfg.env === "production") return sendJson(res, 404, { error: "not found" });
        const hs = health.report(),
          bs = bus.stats(),
          lag = store.get(
            "SELECT MIN(e.received_at) AS t FROM deliveries d JOIN events e ON e.seq=d.event_seq WHERE d.status='pending'",
          )?.t;
        const body = metrics.render({
          mau_service_up: {
            help: "1 when the subsystem answered its last health probe.",
            samples: Object.entries(hs.services).map(([n, s]) => [
              { service: n },
              s.state === "up" ? 1 : 0,
            ]),
          },
          mau_events: { help: "Events in the log.", samples: [[{}, bs.events]] },
          mau_deliveries: {
            help: "Deliveries by state (dead = dead letters).",
            samples: [
              [{ state: "pending" }, bs.pending],
              [{ state: "delivered" }, bs.delivered],
              [{ state: "dead" }, bs.dead],
            ],
          },
          mau_event_lag_seconds: {
            help: "Age of the oldest pending delivery.",
            samples: [
              [{}, lag ? Math.max(0, Math.round((Date.now() - Date.parse(lag)) / 1000)) : 0],
            ],
          },
          mau_login_denied: {
            help: "Denied sign-ins recorded in the audit log.",
            samples: [
              [{}, store.get("SELECT COUNT(*) AS n FROM audit_log WHERE action='login.denied'").n],
            ],
          },
          mau_clock_skew_seconds: {
            help: "Gateway clock minus the lab clock from its Date header (1 s resolution).",
            samples: Object.entries(hs.services)
              .filter(([, s]) => s.clock_skew_sec != null)
              .map(([n, s]) => [{ service: n }, -s.clock_skew_sec]),
          },
          mau_audit_chain_ok: {
            help: "1 when the hash-chained audit log verifies (re-checked at most every MAU_AUDIT_CHECK_TTL_SEC).",
            samples: [[{}, auditChainOk() ? 1 : 0]],
          },
          mau_signin_queue: {
            help: "Sign-ins waiting for, or being served by, VBL (admission control, INT-209).",
            samples: [
              [{ state: "waiting" }, sso.gate.queued],
              [{ state: "active" }, sso.gate.active],
              [{ state: "refused_total" }, sso.gate.stats.rejected],
            ],
          },
          mau_replay_nonces: {
            help: "Entries in the replay-protection store.",
            samples: [[{}, store.get("SELECT COUNT(*) AS n FROM nonces").n]],
          },
          mau_vtl_poller_consecutive_failures: {
            help: "Consecutive failed VTL feed polls.",
            samples: [[{}, poller.failures]],
          },
          mau_publisher_vbl_consecutive_failures: {
            help: "Consecutive failed VBL publisher runs.",
            samples: [[{}, publisher.failures]],
          },
        });
        res.writeHead(200, {
          "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        });
        return res.end(body);
      }
      if (path === "/health/feed" || path === "/health/feed.xml") {
        // INT-145: status feed for staff (JSON or RSS). Only service states and counts: no identities, no secrets.
        const r = await fresh(),
          incidents = Object.entries(r.services)
            .filter(([, s]) => s.state !== "up")
            .map(([n, s]) => ({ service: n, state: s.state, since: s.since, error: s.error }));
        if (path.endsWith(".xml")) {
          const x = (v) =>
            String(v ?? "").replace(
              /[<>&"']/g,
              (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c],
            );
          const items = incidents
            .map(
              (i) =>
                `<item><title>${x(i.service.toUpperCase())} is ${x(i.state)}</title><guid isPermaLink="false">${x(i.service)}-${x(i.since)}</guid><pubDate>${new Date(i.since || Date.now()).toUTCString()}</pubDate><description>${x(i.error || "no detail")}</description></item>`,
            )
            .join("");
          const b = `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>MAU platform status</title><link>${x(cfg.gateway.publicUrl || "/")}</link><description>Platform status: ${x(r.status)}</description><lastBuildDate>${new Date().toUTCString()}</lastBuildDate>${items}</channel></rss>`;
          res.writeHead(200, {
            "Content-Type": "application/rss+xml; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          });
          return res.end(b);
        }
        return sendJson(res, 200, {
          generated_at: new Date().toISOString(),
          status: r.status,
          services: r.services,
          incidents,
          bus: bus.stats(),
          vtl_poller: { consecutive_failures: poller.failures, ...poller.stats },
          vbl_publisher: {
            enabled: publisher.enabled,
            consecutive_failures: publisher.failures,
            ...publisher.stats,
          },
        });
      }
      {
        const host = String(req.headers.host || "")
          .split(":")[0]
          .toLowerCase(); // INT-191: per-lab host names; the lab's own paths are unchanged, only "/" goes to the lab
        if (path === "/" && cfg.hosts.vtl && host === cfg.hosts.vtl) {
          res.writeHead(302, { Location: `${cfg.vtl.base}/` });
          return res.end();
        }
        if (path === "/" && cfg.hosts.vbl && host === cfg.hosts.vbl) {
          res.writeHead(302, { Location: "/app" });
          return res.end();
        }
      }
      if (path === "/platform/go" && req.method === "GET") {
        // INT-154: deep link; only relative /app and /vtl/ targets can come out of resolveLink
        const q = Object.fromEntries(url.searchParams);
        try {
          const r = resolveLink(q);
          res.writeHead(303, {
            Location: r.path,
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
          });
          return res.end();
        } catch (e) {
          if (e instanceof HttpError) return sendJson(res, e.status, { error: e.message });
          throw e;
        }
      }
      if (path === "/platform/healthz.txt") {
        res.writeHead(200, { "Content-Type": "text/plain" });
        return res.end("ok\n");
      }
      if (path === "/" || path === "/platform" || path === "/platform/")
        return serveStatic(res, "index.html");
      if (path === "/platform/mau-config.js") {
        const u = String(baseEnv.MAU_PORTAL_URL || "/");
        res.writeHead(200, {
          "Content-Type": "text/javascript; charset=utf-8",
          "Cache-Control": "no-cache",
          "Content-Security-Policy": GATEWAY_CSP,
        });
        return res.end(
          `window.MAU_PORTAL_URL=${JSON.stringify(/^(https?:\/)?\/[^\s]*$/.test(u) ? u : "/")};`,
        );
      }
      if (path.startsWith("/platform/")) return serveStatic(res, path.slice("/platform/".length));
      if (path === "/api/v1/integration" || path.startsWith("/api/v1/integration/"))
        return await integration(req, res, path.slice("/api/v1/integration".length), url);
      if (path.startsWith("/api/v1/vtl/") || path === "/api/v1/vtl")
        return vtlApi(
          req,
          res,
          path.slice("/api/v1/vtl".length),
          url,
          `${cfg.vtl.base}/api/v1${path.slice("/api/v1/vtl".length)}${url.search}`,
          "alias",
        );
      if (path.startsWith("/api/v1/vbl/") || path === "/api/v1/vbl") {
        if (ended(req, res)) return;
      }
      if (path.startsWith("/api/v1/vbl/") || path === "/api/v1/vbl")
        return proxy(req, res, "vbl", `/api/v1${path.slice("/api/v1/vbl".length)}${url.search}`);
      if (path === cfg.vtl.base || path.startsWith(cfg.vtl.base + "/")) {
        if (path === cfg.vtl.base) {
          res.writeHead(308, { Location: cfg.vtl.base + "/" + url.search });
          return res.end();
        }
        if (path.startsWith(cfg.vtl.base + "/api/"))
          return vtlApi(
            req,
            res,
            path.slice(cfg.vtl.base.length + "/api/v1".length),
            url,
            req.url,
            "browser",
          );
        if (path === cfg.vtl.base + "/" && req.method === "GET" && !(await vtlUp()))
          return proxy(req, res, "vtl", req.url, { injectShell: true }); // the UI is served here, but a lab that is down still gets the usual outage handling: friendly page, JSON 503, audit entry (INT-141)
        if (vtlUi.serve(req, res, path.slice(cfg.vtl.base.length))) return;
        return proxy(req, res, "vtl", req.url, { injectShell: true }); // only the employer signing page (sign.html) still comes from the lab itself
      }
      if (path === "/vbl" || path === "/vbl/") {
        res.writeHead(308, { Location: "/app" });
        return res.end();
      }
      if (path.startsWith("/vbl/")) {
        if (ended(req, res)) return;
      }
      if (path.startsWith("/vbl/"))
        return proxy(req, res, "vbl", path.slice(4) + url.search, {
          injectShell: !path.includes("/api/"),
        });
      if (ended(req, res)) return;
      return proxy(req, res, "vbl", req.url, {
        injectShell: path === "/app" || path.startsWith("/app/") || path === "/lab",
      });
    } catch (e) {
      if (e instanceof HttpError) return sendJson(res, e.status, { error: e.message, ...e.extra });
      log.error("unhandled", { error: e.message, path });
      sendJson(res, 500, { error: "internal error" });
    }
  });
  server.on("upgrade", upgrade);
  server.on("connection", (s) => {
    sockets.add(s);
    s.on("close", () => sockets.delete(s));
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 20000;

  // INT-167: reload settings and secrets from the environment (+ MAU_ENV_FILE) into the running gateway; nothing listening is touched
  const overrides = {}; // values passed to reload() programmatically stay in force for later reloads (the env file and the process environment are re-read every time)
  function reload(extra = {}) {
    Object.assign(overrides, extra);
    const env = { ...baseEnv, ...readEnvFile(cfg.envFile), ...overrides };
    const r = reloadConfig(cfg, env, { limiters });
    metrics.inc("mau_config_reloads_total");
    return r;
  }
  return {
    cfg,
    server,
    store,
    audit,
    bus,
    sso,
    registry,
    health,
    poller,
    publisher,
    metrics,
    box,
    log,
    enricher,
    notifier,
    oidc,
    stepup,
    abuse,
    signer,
    reload,
    async start() {
      const miss = assertProduction(cfg);
      if (miss.length) throw new Error("refusing to start in production: " + miss.join("; "));
      await new Promise((ok, no) => {
        server.once("error", no);
        server.listen(cfg.gateway.port, cfg.gateway.host, ok);
      });
      health.start();
      bus.start();
      if (cfg.bus.pollVtl) poller.start();
      publisher.start();
      audit.record("gateway", "gateway.started", null, { port: server.address().port });
      log.info("gateway listening", {
        host: cfg.gateway.host,
        port: server.address().port,
        env: cfg.env,
      });
      return server.address().port;
    },
    async stop() {
      health.stop();
      bus.stop();
      poller.stop();
      publisher.stop();
      await enricher.idle().catch(() => {});
      for (const a of Object.values(agents)) a.destroy();
      await new Promise((ok) => {
        server.close(ok);
        setTimeout(() => {
          for (const s of sockets) s.destroy();
        }, 3000).unref();
        server.closeIdleConnections?.();
      });
      audit.record("gateway", "gateway.stopped");
      store.close();
    },
  };
}
