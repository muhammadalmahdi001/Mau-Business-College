import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { PoeError } from "../core/service";
import type { Actor } from "../core/types";
import type { Runtime } from "./types";

/** Configuration of one external system (the host portal's LMS, gradebook, notification API, storage…). Stored in the config collection under `integration:<name>`. */
export interface IntegrationConfig {
  name: string;
  baseUrl: string;
  auth: { kind: "none" | "bearer" | "api_key_header"; secretName?: string; header?: string };
  timeoutMs?: number;
  allowPrivateNetwork?: boolean;
  allowedHosts?: string[];
  documentedBy?: string;
  enabled: boolean;
  paths?: Record<string, string>;
}
export interface CallResult<T = unknown> {
  ok: boolean;
  status: number;
  body: T | null;
  ms: number;
  error?: string;
  retryAfterSec?: number;
}
const SYSTEM: Actor = { id: "system:integration", roles: ["system_admin"] };
const PRIVATE = [
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
  /^::1$/,
  /^fc/i,
  /^fd/i,
  /^fe80/i,
];

/** Resolves the host and refuses private, loopback and link-local addresses unless the integration is explicitly marked as on the private network (SSRF guard). */
export async function assertSafeTarget(
  url: URL,
  cfg: IntegrationConfig,
  nodeEnv: string,
): Promise<void> {
  if (
    url.protocol !== "https:" &&
    !(url.protocol === "http:" && (nodeEnv !== "production" || cfg.allowPrivateNetwork))
  )
    throw new PoeError("INSECURE_TARGET", "integrations must use https in production", 400);
  if (cfg.allowedHosts?.length && !cfg.allowedHosts.includes(url.hostname))
    throw new PoeError(
      "HOST_NOT_ALLOWED",
      `${url.hostname} is not an allowed host for ${cfg.name}`,
      400,
    );
  if (cfg.allowPrivateNetwork) return;
  const addrs = isIP(url.hostname)
    ? [url.hostname]
    : (await lookup(url.hostname, { all: true })).map((a) => a.address);
  for (const a of addrs)
    if (PRIVATE.some((p) => p.test(a)))
      throw new PoeError("PRIVATE_TARGET", `${url.hostname} resolves to a private address`, 400);
}

export function loadIntegration(rt: Runtime, name: string): IntegrationConfig {
  const c = rt.store.get<IntegrationConfig>("admin.config", `integration:${name}`);
  if (!c) throw new PoeError("NOT_CONFIGURED", `integration '${name}' is not configured`, 503);
  if (!c.enabled) throw new PoeError("DISABLED", `integration '${name}' is disabled`, 503);
  return c;
}

/** Calls an integration: checks the circuit (AUTO-019), resolves the secret from the vault (SEC-023), applies timeout, records the outcome for monitoring (OPS-011) and feeds the circuit breaker. Never throws for HTTP errors; it throws for configuration and policy problems. */
export async function callIntegration<T = unknown>(
  rt: Runtime,
  name: string,
  req: {
    method?: string;
    path: string;
    query?: Record<string, string | number | undefined>;
    body?: unknown;
    headers?: Record<string, string>;
    idempotencyKey?: string;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<CallResult<T>> {
  const cfg = loadIntegration(rt, name);
  const now = rt.clock();
  let allowed = true;
  try {
    allowed = (
      await rt.call<{ allow: boolean }>("POE-AUTO-019", { op: "check", integration: name }, SYSTEM)
    ).allow;
  } catch {
    allowed = true;
  }
  if (!allowed)
    return {
      ok: false,
      status: 503,
      body: null,
      ms: 0,
      error: "circuit open: the external service is being given time to recover",
    };
  const url = new URL(
    req.path.replace(/^\//, ""),
    cfg.baseUrl.endsWith("/") ? cfg.baseUrl : cfg.baseUrl + "/",
  );
  for (const [k, v] of Object.entries(req.query ?? {}))
    if (v !== undefined) url.searchParams.set(k, String(v));
  await assertSafeTarget(url, cfg, rt.config.nodeEnv);
  const headers: Record<string, string> = { Accept: "application/json", ...(req.headers ?? {}) };
  if (req.body !== undefined) headers["Content-Type"] = "application/json";
  if (req.idempotencyKey) headers["Idempotency-Key"] = req.idempotencyKey;
  if (cfg.auth.kind !== "none") {
    if (!cfg.auth.secretName)
      throw new PoeError("NOT_CONFIGURED", `integration '${name}' needs a secret name`, 503);
    const s = await rt.call<{ value: string }>(
      "POE-SEC-023",
      { op: "use", name: cfg.auth.secretName, purpose: `call ${name}` },
      SYSTEM,
    );
    if (cfg.auth.kind === "bearer") headers.Authorization = `Bearer ${s.value}`;
    else headers[cfg.auth.header ?? "X-API-Key"] = s.value;
  }
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), cfg.timeoutMs ?? 15000);
  let out: CallResult<T>;
  try {
    const r = await fetchImpl(url, {
      method: req.method ?? (req.body !== undefined ? "POST" : "GET"),
      headers,
      body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
      signal: ctl.signal,
      redirect: "manual",
    });
    const text = await r.text();
    let body: T | null = null;
    try {
      body = text ? (JSON.parse(text) as T) : null;
    } catch {
      body = null;
    }
    const ra = Number(r.headers.get("retry-after"));
    out = {
      ok: r.ok,
      status: r.status,
      body,
      ms: Date.now() - t0,
      error: r.ok ? undefined : `HTTP ${r.status}`,
      retryAfterSec: Number.isFinite(ra) && ra > 0 ? ra : undefined,
    };
  } catch (e: any) {
    out = {
      ok: false,
      status: 0,
      body: null,
      ms: Date.now() - t0,
      error: e?.name === "AbortError" ? "timeout" : String(e?.message ?? e).slice(0, 160),
    };
  } finally {
    clearTimeout(timer);
  }
  const id = `${name}:${now.getTime()}:${rt.store.nextSeq("integration.call.seq")}`;
  rt.store.put("integration.calls", id, {
    name,
    at: now.toISOString(),
    ok: out.ok,
    ms: out.ms,
    status: out.status,
    error: out.error,
    path: req.path.split("?")[0],
  });
  pruneCalls(rt, 2000);
  try {
    await rt.call(
      "POE-AUTO-019",
      { op: "record", integration: name, ok: out.ok, errorKind: out.error },
      SYSTEM,
    );
  } catch {
    /* circuit bookkeeping must not break the call */
  }
  return out;
}
function pruneCalls(rt: Runtime, keep: number): void {
  if (rt.store.count("integration.calls") <= keep * 1.2) return;
  const all = rt.store
    .list<{ at: string }>("integration.calls")
    .sort((a, b) => a.doc.at.localeCompare(b.doc.at));
  for (const x of all.slice(0, all.length - keep)) rt.store.delete("integration.calls", x.id);
}

/** Source-identifier registry (INT-023): (source, sourceId) ↔ local id. */
export interface SourceLink {
  source: string;
  sourceId: string;
  entity: string;
  localId: string;
  firstSeenAt: string;
  lastSeenAt: string;
  sourceVersion?: string;
  sourceHash?: string;
}
export const linkKey = (source: string, entity: string, sourceId: string) =>
  `${source}|${entity}|${sourceId}`;
export function findLink(
  rt: Runtime,
  source: string,
  entity: string,
  sourceId: string,
): SourceLink | null {
  return rt.store.get<SourceLink>("integration.links", linkKey(source, entity, sourceId));
}
export function putLink(rt: Runtime, l: SourceLink): void {
  rt.store.put("integration.links", linkKey(l.source, l.entity, l.sourceId), l);
}

/** Binary variant of callIntegration (storage mirror): sends/receives raw bytes with the same safety checks, secret handling, recording and breaker bookkeeping. */
export async function callIntegrationRaw(
  rt: Runtime,
  name: string,
  req: {
    method: "PUT" | "GET" | "HEAD" | "DELETE";
    path: string;
    body?: Uint8Array;
    headers?: Record<string, string>;
  },
  fetchImpl: typeof fetch = fetch,
): Promise<{
  ok: boolean;
  status: number;
  bytes: Uint8Array | null;
  headers: Record<string, string>;
  ms: number;
  error?: string;
}> {
  const cfg = loadIntegration(rt, name);
  const now = rt.clock();
  let allowed = true;
  try {
    allowed = (
      await rt.call<{ allow: boolean }>("POE-AUTO-019", { op: "check", integration: name }, SYSTEM)
    ).allow;
  } catch {
    allowed = true;
  }
  if (!allowed)
    return { ok: false, status: 503, bytes: null, headers: {}, ms: 0, error: "circuit open" };
  const url = new URL(
    req.path.replace(/^\//, ""),
    cfg.baseUrl.endsWith("/") ? cfg.baseUrl : cfg.baseUrl + "/",
  );
  await assertSafeTarget(url, cfg, rt.config.nodeEnv);
  const headers: Record<string, string> = { ...(req.headers ?? {}) };
  if (cfg.auth.kind !== "none") {
    if (!cfg.auth.secretName)
      throw new PoeError("NOT_CONFIGURED", `integration '${name}' needs a secret name`, 503);
    const s = await rt.call<{ value: string }>(
      "POE-SEC-023",
      { op: "use", name: cfg.auth.secretName, purpose: `call ${name}` },
      SYSTEM,
    );
    if (cfg.auth.kind === "bearer") headers.Authorization = `Bearer ${s.value}`;
    else headers[cfg.auth.header ?? "X-API-Key"] = s.value;
  }
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), cfg.timeoutMs ?? 60000);
  let out: {
    ok: boolean;
    status: number;
    bytes: Uint8Array | null;
    headers: Record<string, string>;
    ms: number;
    error?: string;
  };
  try {
    const r = await fetchImpl(url, {
      method: req.method,
      headers,
      body: req.body as unknown as BodyInit,
      signal: ctl.signal,
      redirect: "manual",
    });
    const bytes =
      req.method === "GET" ? new Uint8Array(await r.arrayBuffer()) : (await r.arrayBuffer(), null);
    const h: Record<string, string> = {};
    r.headers.forEach((v, k) => {
      h[k] = v;
    });
    out = {
      ok: r.ok,
      status: r.status,
      bytes,
      headers: h,
      ms: Date.now() - t0,
      error: r.ok ? undefined : `HTTP ${r.status}`,
    };
  } catch (e: any) {
    out = {
      ok: false,
      status: 0,
      bytes: null,
      headers: {},
      ms: Date.now() - t0,
      error: e?.name === "AbortError" ? "timeout" : String(e?.message ?? e).slice(0, 160),
    };
  } finally {
    clearTimeout(timer);
  }
  rt.store.put(
    "integration.calls",
    `${name}:${now.getTime()}:${rt.store.nextSeq("integration.call.seq")}`,
    {
      name,
      at: now.toISOString(),
      ok: out.ok,
      ms: out.ms,
      status: out.status,
      error: out.error,
      path: req.path.split("?")[0],
    },
  );
  pruneCalls(rt, 2000);
  try {
    await rt.call(
      "POE-AUTO-019",
      { op: "record", integration: name, ok: out.ok, errorKind: out.error },
      SYSTEM,
    );
  } catch {
    /* ignore */
  }
  return out;
}
