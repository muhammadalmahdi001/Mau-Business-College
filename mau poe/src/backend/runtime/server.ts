import { randomBytes } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { join, resolve } from "node:path";
import { PoeError } from "../core/service";
import type { Actor, Role } from "../core/types";
import { ALL_ROLES } from "../core/types";
import { C } from "./collections";
import type { PoeApp } from "./app";
import type { DomainEvent } from "./types";
import {
  StaticServer,
  clientIp,
  corsFor,
  parseJson,
  readBody,
  requestId,
  securityHeaders,
} from "./http-utils";
import { routeLabel } from "./metrics";
import { handleBff, publicBrand } from "../bff";
import { suspendedIds } from "../bff/admin";
import { ctEqual } from "../core/crypto";
import { startPlatformMetrics } from "./platform-metrics";
import { handleSso, portalPreLogin } from "./sso";
import sec001 from "../services/sec/POE-SEC-001";

const SYSTEM: Actor = { id: "system:server", roles: ["system_admin"] };

export interface ServerOptions {
  staticDir?: string;
  maxRequestsPerMinute?: number;
  loginAttemptsPerMinute?: number;
  /** Reverse proxies whose X-Forwarded-For is believed (exact IPs or IPv4 CIDRs). Empty: the header is ignored. */
  trustedProxies?: string[];
  /** Browser origins of the main portal that may call the API. */
  corsOrigins?: string[];
  hsts?: boolean;
  metricsToken?: string;
  maxJsonBytes?: number;
  maxChunkBytes?: number;
  maxSseStreams?: number;
  maxSseStreamsPerActor?: number;
  requestTimeoutMs?: number;
  headersTimeoutMs?: number;
  keepAliveTimeoutMs?: number;
  logLevel?: "debug" | "info" | "warn" | "error" | "silent";
  log?: (line: string) => void;
}

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 } as const;

/**
 * HTTP surface of the standalone subsystem. Everything sensitive is a service call (so role checks are uniform); this file does
 * transport: who is calling (token, machine key), who may call from a browser (CORS), request ids, rate limits, bodies, event
 * streams, health and metrics, and the static app.
 */
export function createHttpServer(app: PoeApp, so: ServerOptions = {}): Server {
  const staticFiles = new StaticServer(
    resolve(so.staticDir ?? join(process.cwd(), "dist")),
    !!so.hsts,
  );
  const trusted = so.trustedProxies ?? [];
  const origins = so.corsOrigins ?? [];
  const JSON_LIMIT = so.maxJsonBytes ?? 1_000_000;
  const CHUNK_LIMIT = so.maxChunkBytes ?? 8 * 1024 * 1024;
  const limiter = new Map<string, { tokens: number; at: number }>();
  const m = app.metrics;
  startPlatformMetrics(app);
  const level = LEVELS[so.logLevel ?? "info"];
  const out = so.log ?? ((l: string) => process.stdout.write(l + "\n"));
  const log = (lvl: keyof typeof LEVELS, msg: string, extra: Record<string, unknown> = {}) => {
    if (LEVELS[lvl] >= level)
      out(JSON.stringify({ t: app.rt.clock().toISOString(), level: lvl, msg, ...extra }));
  };
  const sse = { total: 0, perActor: new Map<string, number>() };

  async function actorFrom(req: IncomingMessage, ip: string): Promise<Actor | null> {
    const auth = req.headers.authorization ?? "";
    if (auth.startsWith("Bearer poe_")) return app.apiKeys.authenticate(auth.slice(7), ip);
    if (auth.startsWith("Bearer ")) {
      try {
        const r = await app.rt.call<{ valid: boolean; actor?: Actor }>(
          "POE-SEC-001",
          {
            op: "verify",
            token: auth.slice(7),
            secret: signingSecret(app),
            issuer: "poe-standalone",
            audience: "poe",
          },
          SYSTEM,
        );
        if (!r.valid) return null;
        return suspendedIds(app.store).includes(r.actor!.id) ? null : r.actor!;
      } catch {
        return null;
      }
    }
    const dev = req.headers["x-poe-dev-actor"];
    if (app.options.allowDevActorHeader && typeof dev === "string") {
      const [id, roles = ""] = dev.split(":");
      const rs = roles.split(",").filter((r): r is Role => (ALL_ROLES as string[]).includes(r));
      return id ? { id, roles: rs } : null;
    }
    return null;
  }

  async function throttle(key: string, perMinute: number): Promise<boolean> {
    const now = app.rt.clock().getTime();
    const b = limiter.get(key) ?? { tokens: perMinute, at: now };
    const r = await app.rt.call<{ allowed: boolean; tokens: number; at: number }>(
      "POE-AUTO-022",
      { bucket: b, capacity: perMinute, refillPerSec: perMinute / 60, cost: 1, nowMs: now },
      SYSTEM,
    );
    limiter.set(key, { tokens: r.tokens, at: r.at });
    if (limiter.size > 5000)
      for (const k of limiter.keys()) {
        limiter.delete(k);
        if (limiter.size < 4000) break;
      }
    return r.allowed;
  }

  const server = createServer(async (req, res) => {
    const t0 = process.hrtime.bigint();
    const rid = requestId(req, () => randomBytes(9).toString("base64url"));
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const method = req.method ?? "GET";
    const ip = clientIp(req.socket.remoteAddress, req.headers["x-forwarded-for"], trusted);
    const isApi = path.startsWith("/api/");
    const cors = isApi
      ? corsFor(req.headers.origin, origins, method, req.headers.host)
      : { allowed: true, headers: {} as Record<string, string> };
    const base: Record<string, string> = { "X-Request-Id": rid, ...cors.headers };
    let status = 500;
    const send = (st: number, body: unknown, headers: Record<string, string> = {}) => {
      status = st;
      const s = typeof body === "string" ? body : JSON.stringify(body);
      res.writeHead(st, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        ...securityHeaders({ hsts: !!so.hsts }),
        ...base,
        ...headers,
      });
      res.end(s);
    };
    res.on("finish", () => {
      const secs = Number(process.hrtime.bigint() - t0) / 1e9;
      const route = isApi
        ? routeLabel(path)
        : path.startsWith("/healthz") || path.startsWith("/readyz") || path === "/metrics"
          ? path
          : "static";
      m.inc("poe_http_requests_total", "HTTP requests by route, method and status class", {
        route,
        method,
        status: `${Math.floor(status / 100)}xx`,
      });
      m.observe("poe_http_request_duration_seconds", "HTTP request time", secs, { route });
      if (route !== "/healthz" && route !== "/readyz")
        log(status >= 500 ? "error" : status >= 400 ? "warn" : "info", "request", {
          rid,
          method,
          path: route === "static" ? path : path.replace(/\/[A-Za-z0-9_-]{24,}/g, "/…"),
          status,
          ms: Math.round(secs * 1000),
          ip,
        });
    });
    try {
      if (isApi && method === "OPTIONS") {
        if (!cors.allowed) return send(403, { error: "ORIGIN_NOT_ALLOWED" });
        status = 204;
        res.writeHead(204, { ...base, ...securityHeaders({ hsts: !!so.hsts }) });
        return void res.end();
      }
      if (isApi && !cors.allowed)
        return send(403, {
          error: "ORIGIN_NOT_ALLOWED",
          message: "this origin may not call the API from a browser",
        });

      if (path === "/healthz")
        return send(200, { status: "alive", at: app.rt.clock().toISOString() });
      if (path === "/readyz") {
        const r = await app.rt.call<{ httpStatus: number }>(
          "POE-OPS-016",
          { probe: "ready" },
          SYSTEM,
        );
        return send(r.httpStatus, r);
      }
      if (path === "/metrics") {
        const bearer = String(req.headers.authorization ?? "").replace(/^Bearer /, "");
        const local = ip === "127.0.0.1" || ip === "::1";
        const ok = so.metricsToken
          ? ctEqual(bearer, so.metricsToken)
          : local && !req.headers["x-forwarded-for"];
        if (!ok) return send(404, { error: "NOT_FOUND" });
        return send(200, app.metrics.render(), {
          "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
        });
      }

      if (path.startsWith("/api/poe/")) {
        if (!(await throttle(`ip:${ip}`, so.maxRequestsPerMinute ?? 600)))
          return send(
            429,
            { error: "RATE_LIMITED", message: "too many requests; slow down" },
            { "Retry-After": "5" },
          );

        if (path === "/api/poe/v1/public/brand" && method === "GET")
          return send(200, publicBrand(app));
        if (path.startsWith("/api/poe/auth/sso/") && method === "GET") {
          const r = await handleSso(
            app,
            req,
            path,
            url.searchParams,
            signingSecret(app),
            (actorId, roles) =>
              sec001.execute(
                {
                  op: "issue",
                  actorId,
                  roles,
                  secret: signingSecret(app),
                  issuer: "poe-standalone",
                  audience: "poe",
                  ttlSec: 8 * 3600,
                },
                { now: () => app.rt.clock() } as any,
              ) as { token: string; expiresAt: string },
          );
          if (r) {
            m.inc("poe_sso_total", "Sign-in through the main portal", { status: String(r.status) });
            if (r.body === undefined) {
              res.writeHead(r.status, { "Cache-Control": "no-store", ...securityHeaders({ hsts: !!so.hsts }), ...base, ...r.headers });
              return void res.end();
            }
            return send(r.status, r.body, r.headers);
          }
        }
        if (path === "/api/poe/auth/login" && method === "POST") {
          const per = so.loginAttemptsPerMinute ?? 10;
          if (!(await throttle(`login-ip:${ip}`, per))) {
            m.inc("poe_login_throttled_total", "Sign-in attempts refused by the rate limit", {
              by: "ip",
            });
            return send(
              429,
              { error: "RATE_LIMITED", message: "too many sign-in attempts; wait a minute" },
              { "Retry-After": "30" },
            );
          }
          const b = (parseJson(await readBody(req, JSON_LIMIT)) ?? {}) as Record<string, unknown>;
          const username = String(b.username ?? "")
            .toLowerCase()
            .slice(0, 120);
          if (!(await throttle(`login-user:${username}`, per))) {
            m.inc("poe_login_throttled_total", "Sign-in attempts refused by the rate limit", {
              by: "user",
            });
            return send(
              429,
              { error: "RATE_LIMITED", message: "too many sign-in attempts; wait a minute" },
              { "Retry-After": "30" },
            );
          }
          const pre = await portalPreLogin(app, String(b.username ?? "").trim(), String(b.password ?? ""));
          if (pre.action === "deny") {
            m.inc("poe_logins_total", "Sign-in attempts", { result: "failed" });
            return send(401, { error: "LOGIN_FAILED", message: pre.message, mfaRequired: false });
          }
          const r = await app.rt.call<any>(
            "POE-SEC-022",
            {
              op: "login",
              username: String(b.username ?? ""),
              password: String(b.password ?? ""),
              otp: b.otp ? String(b.otp) : undefined,
              secret: signingSecret(app),
            },
            SYSTEM,
          );
          m.inc("poe_logins_total", "Sign-in attempts", {
            result: r.ok ? "ok" : r.mfaRequired ? "mfa_required" : "failed",
          });
          return send(
            r.ok ? 200 : 401,
            r.ok
              ? { token: r.token, expiresAt: r.expiresAt, actor: r.actor }
              : { error: "LOGIN_FAILED", message: r.message, mfaRequired: r.mfaRequired ?? false },
          );
        }

        const actor = await actorFrom(req, ip);
        if (!actor) {
          m.inc("poe_unauthenticated_total", "API requests without a valid credential");
          return send(401, { error: "UNAUTHENTICATED" }, { "WWW-Authenticate": "Bearer" });
        }
        if (!(await throttle(`actor:${actor.id}`, so.maxRequestsPerMinute ?? 600)))
          return send(
            429,
            { error: "RATE_LIMITED", message: "too many requests; slow down" },
            { "Retry-After": "5" },
          );

        if (path.startsWith("/api/poe/v1/")) {
          const r = await handleBff(
            app,
            {
              method,
              path,
              query: url.searchParams,
              readJson: async () => parseJson(await readBody(req, JSON_LIMIT)),
            },
            actor,
          );
          return send(r.status, r.body);
        }
        if (path === "/api/poe/me") return send(200, { actor });
        if (path === "/api/poe/openapi.json")
          return send(200, await app.rt.call("POE-INT-011", { baseUrl: "/api/poe" }, actor));
        if (path === "/api/poe/events" && req.headers.accept?.includes("text/event-stream"))
          return openStream(req, res, actor, url, base, rid);
        if (path === "/api/poe/events")
          return send(200, {
            events: visibleEvents(
              app.rt.bus.since(Number(url.searchParams.get("since") ?? 0), 200),
              actor,
            ),
          });

        let mt: RegExpExecArray | null;
        if (
          (mt = /^\/api\/poe\/uploads\/([A-Za-z0-9_-]{6,64})\/chunk$/.exec(path)) &&
          method === "PUT"
        ) {
          const bytes = new Uint8Array(await readBody(req, CHUNK_LIMIT));
          const off = Number(req.headers["x-chunk-offset"]);
          if (!Number.isInteger(off) || off < 0)
            throw new PoeError("VALIDATION", "X-Chunk-Offset must be a whole number of bytes", 422);
          const o = await app.rt.call(
            "POE-ACC-009",
            {
              op: "append",
              sessionId: mt[1],
              offset: off,
              chunkSha256: String(req.headers["x-chunk-sha256"] ?? ""),
              bytes,
            },
            actor,
          );
          return send(200, { data: o });
        }
        if ((mt = /^\/api\/poe\/files\/([a-f0-9]{64})$/.exec(path)) && method === "GET") {
          status = 200;
          return await download(app, res, actor, mt[1], url, base);
        }
        if ((mt = /^\/api\/poe(\/services(?:\/POE-[A-Z]+-\d{3})?)$/.exec(path))) {
          const body = method === "POST" ? parseJson(await readBody(req, JSON_LIMIT)) : null;
          const r = await app.gateway({ method, path: "/poe" + mt[1], body, actor });
          return send(r.status, r.body);
        }
        return send(404, { error: "NOT_FOUND" });
      }
      if (method !== "GET" && method !== "HEAD")
        return send(405, { error: "METHOD_NOT_ALLOWED" }, { Allow: "GET, HEAD" });
      status = staticFiles.serve(req, res, path, { "X-Request-Id": rid });
    } catch (e: any) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (e instanceof PoeError)
        return send(e.status, { error: e.code, message: e.message, details: e.details });
      app.rt.audit({
        actor: "system:server",
        action: "server.error",
        entity: "http",
        entityId: path,
        data: { name: e?.name, rid },
      });
      log("error", "unhandled", {
        rid,
        name: e?.name,
        message: String(e?.message ?? "").slice(0, 200),
      });
      return send(500, { error: "INTERNAL", message: "unexpected error", requestId: rid }); // details are never echoed (POE-OPS-008)
    }
  });

  function openStream(
    req: IncomingMessage,
    res: ServerResponse,
    actor: Actor,
    url: URL,
    base: Record<string, string>,
    rid: string,
  ): void {
    const mine = sse.perActor.get(actor.id) ?? 0;
    if (sse.total >= (so.maxSseStreams ?? 500) || mine >= (so.maxSseStreamsPerActor ?? 4)) {
      res.writeHead(429, { "Content-Type": "application/json", "Retry-After": "10", ...base });
      return void res.end(
        JSON.stringify({
          error: "TOO_MANY_STREAMS",
          message: "too many open live-update connections",
        }),
      );
    }
    sse.total++;
    sse.perActor.set(actor.id, mine + 1);
    m.set("poe_sse_streams", "Open live-update streams", sse.total);
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
      ...securityHeaders({ hsts: !!so.hsts }),
      ...base,
    });
    let last = Number(
      req.headers["last-event-id"] ?? url.searchParams.get("since") ?? app.rt.bus.lastSeq(),
    );
    if (!Number.isFinite(last)) last = app.rt.bus.lastSeq();
    const push = () => {
      for (const e of visibleEvents(app.rt.bus.since(last, 100), actor)) {
        res.write(`id: ${e.seq}\nevent: poe\ndata: ${JSON.stringify(e)}\n\n`);
      }
      const top = app.rt.bus.since(last, 100);
      if (top.length) last = top[top.length - 1].seq;
    };
    const t = setInterval(() => {
      try {
        push();
        res.write(": keep-alive\n\n");
      } catch {
        done();
      }
    }, 2000);
    push();
    let closed = false;
    const done = () => {
      if (closed) return;
      closed = true;
      clearInterval(t);
      sse.total--;
      const n = (sse.perActor.get(actor.id) ?? 1) - 1;
      if (n <= 0) sse.perActor.delete(actor.id);
      else sse.perActor.set(actor.id, n);
      m.set("poe_sse_streams", "Open live-update streams", sse.total);
    };
    req.on("close", done);
    res.on("close", done);
    res.on("error", done);
    void rid;
  }

  server.requestTimeout = so.requestTimeoutMs ?? 120_000;
  server.headersTimeout = so.headersTimeoutMs ?? 15_000;
  server.keepAliveTimeout = so.keepAliveTimeoutMs ?? 65_000;
  server.maxHeadersCount = 100;
  return server;
}

function signingSecret(app: PoeApp): string {
  return Buffer.from(app.signingKey).toString("hex");
}

/** Students see only events about themselves; staff roles see operational events; nobody sees another learner's private data. */
export function visibleEvents(events: DomainEvent[], actor: Actor): DomainEvent[] {
  const staff = actor.roles.some((r) => r !== "student");
  return events.filter(
    (e) =>
      (staff && !e.type.startsWith("identity.")) ||
      (e.data && (e.data.learnerId === actor.id || e.data.userId === actor.id)),
  );
}

async function download(
  app: PoeApp,
  res: ServerResponse,
  actor: Actor,
  fileId: string,
  url: URL,
  base: Record<string, string>,
): Promise<void> {
  const token = url.searchParams.get("token") ?? "";
  const v = await app.rt.call<{ valid?: boolean }>(
    "POE-SEC-013",
    { op: "verify", secret: signingSecret(app), token, evidenceId: fileId },
    actor,
  );
  const fm = v.valid ? app.store.get<any>(C.fileMeta, fileId) : null;
  if (!fm) {
    res.writeHead(403, { "Content-Type": "application/json", ...base });
    res.end(
      JSON.stringify({ error: "LINK_INVALID", message: "download link is invalid or has expired" }),
    );
    return;
  }
  const meta = app.rt.blobs.head(fm.blobKey);
  if (!meta) {
    res.writeHead(404, base);
    res.end();
    return;
  }
  res.writeHead(200, {
    "Content-Type": fm.mime ?? "application/octet-stream",
    "Content-Length": String(meta.sizeBytes),
    "Content-Disposition": `attachment; filename="${String(fm.name ?? fileId).replace(/[^\w.\- ]/g, "_")}"`,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...base,
  });
  try {
    for await (const chunk of app.rt.blobs.read(fm.blobKey))
      if (!res.write(chunk)) await new Promise((r) => res.once("drain", r));
  } catch {
    res.destroy();
    return;
  }
  res.end();
}

/** Stops accepting connections, lets requests in flight finish, then closes what is left (open event streams never finish by themselves). */
export function gracefulClose(server: Server, graceMs: number): Promise<void> {
  return new Promise((done) => {
    server.close(() => done());
    server.closeIdleConnections();
    const t = setTimeout(() => {
      server.closeAllConnections();
    }, graceMs);
    t.unref();
  });
}
