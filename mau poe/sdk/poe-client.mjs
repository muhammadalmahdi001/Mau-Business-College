// A small client for the main portal's server to call the PoE service, and a verifier for the webhooks PoE sends.
// No dependencies; Node 18+ (global fetch). Use it from servers only: an access key must never reach a browser.
//
//   import { PoeClient, verifyWebhook, createWebhookHandler } from './sdk/poe-client.mjs';
//   const poe = new PoeClient({ baseUrl: 'https://poe.example.ac.ke', apiKey: process.env.POE_API_KEY });
//   const overview = await poe.get('/settings/overview');
import { createHmac, timingSafeEqual } from "node:crypto";

export class PoeApiError extends Error {
  constructor(status, body, requestId) {
    const e = body && typeof body.error === "object" ? body.error : null;
    super((e && (e.why || e.title)) || body?.message || `PoE answered ${status}`);
    this.name = "PoeApiError";
    this.status = status;
    this.code = (typeof body?.error === "string" ? body.error : e?.code) ?? null;
    this.problems = body?.details?.problems ?? e?.problems ?? null;
    this.requestId = requestId ?? null;
    this.body = body;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class PoeClient {
  /** @param {{ baseUrl: string, apiKey: string, fetch?: typeof fetch, timeoutMs?: number, retries?: number, userAgent?: string }} o */
  constructor(o) {
    if (!o?.baseUrl || !/^https?:\/\//.test(o.baseUrl))
      throw new TypeError("baseUrl must be an http(s) address");
    if (!o.apiKey || !/^poe_k\d+_/.test(o.apiKey))
      throw new TypeError("apiKey must be a PoE access key (poe_k...)");
    this.baseUrl = o.baseUrl.replace(/\/$/, "");
    this.apiKey = o.apiKey;
    this.fetch = o.fetch ?? fetch;
    this.timeoutMs = o.timeoutMs ?? 15_000;
    this.retries = o.retries ?? 3;
    this.userAgent = o.userAgent ?? "poe-client/1";
  }

  /** One request. GET is retried on network errors, 429 and 5xx (honouring Retry-After); other methods are never retried, because a repeat could do the thing twice. */
  async request(method, path, body) {
    const url = `${this.baseUrl}/api/poe/v1${path.startsWith("/") ? path : `/${path}`}`;
    const attempts = method === "GET" ? this.retries + 1 : 1;
    let last;
    for (let i = 0; i < attempts; i++) {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), this.timeoutMs);
      try {
        const res = await this.fetch(url, {
          method,
          signal: ctl.signal,
          headers: {
            authorization: `Bearer ${this.apiKey}`,
            "content-type": "application/json",
            "user-agent": this.userAgent,
            accept: "application/json",
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        const requestId = res.headers.get("x-request-id");
        const text = await res.text();
        let parsed = null;
        try {
          parsed = text ? JSON.parse(text) : null;
        } catch {
          parsed = { message: text.slice(0, 200) };
        }
        if (res.status >= 200 && res.status < 300)
          return parsed?.data !== undefined && Object.keys(parsed).length === 1
            ? parsed.data
            : parsed;
        last = new PoeApiError(res.status, parsed, requestId);
        if (attempts > 1 && (res.status === 429 || res.status >= 500) && i < attempts - 1) {
          const ra = Number(res.headers.get("retry-after"));
          await sleep(
            Number.isFinite(ra) && ra > 0 ? Math.min(ra, 30) * 1000 : Math.min(250 * 2 ** i, 4000),
          );
          continue;
        }
        throw last;
      } catch (e) {
        if (e instanceof PoeApiError) throw e;
        last = Object.assign(
          new Error(
            e?.name === "AbortError"
              ? `PoE did not answer within ${this.timeoutMs} ms`
              : `could not reach PoE: ${e?.message ?? e}`,
          ),
          { name: "PoeNetworkError", cause: e },
        );
        if (i < attempts - 1) {
          await sleep(Math.min(250 * 2 ** i, 4000));
          continue;
        }
        throw last;
      } finally {
        clearTimeout(timer);
      }
    }
    throw last;
  }
  get(path) {
    return this.request("GET", path);
  }
  post(path, body = {}) {
    return this.request("POST", path, body);
  }

  /* A few typed shortcuts for what a portal usually needs. Anything else: get()/post(). */
  settingsOverview() {
    return this.get("/settings/overview");
  }
  setting(id) {
    return this.get(`/settings/${encodeURIComponent(id)}`);
  }
  accommodationQueue() {
    return this.get("/accommodations/queue");
  }
}

/* ------------------------------------------------------------------ webhooks */

/** Checks `X-Poe-Signature` against the raw body. `secrets` may hold several secrets (current and previous) during a rotation. */
export function verifyWebhook(
  rawBody,
  header,
  secrets,
  { toleranceSeconds = 300, now = () => Date.now() / 1000 } = {},
) {
  if (typeof header !== "string" || !header)
    return { ok: false, reason: "missing signature header" };
  const parts = header.split(",").map((p) => p.trim());
  const t = Number(parts.find((p) => p.startsWith("t="))?.slice(2));
  if (!Number.isInteger(t)) return { ok: false, reason: "no timestamp" };
  if (Math.abs(now() - t) > toleranceSeconds)
    return { ok: false, reason: "timestamp outside the allowed window" };
  const sigs = parts.filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!sigs.length) return { ok: false, reason: "no signature" };
  const body = typeof rawBody === "string" ? rawBody : Buffer.from(rawBody).toString("utf8");
  for (const s of [].concat(secrets)) {
    const want = createHmac("sha256", s).update(`${t}.${body}`).digest("hex");
    for (const got of sigs)
      if (got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want)))
        return { ok: true };
  }
  return { ok: false, reason: "signature does not match" };
}

/**
 * A request handler for Node's http (and Express with `express.raw`). It verifies the signature, ignores a delivery it has seen
 * (PoE delivers at least once), calls `onEvent(event)`, and answers 200 only after `onEvent` returned. If `onEvent` throws, it
 * answers 500 so PoE retries. `seen` is any object with has/add (a Set works for one process; use your database across several).
 */
export function createWebhookHandler({
  secrets,
  onEvent,
  seen = new Set(),
  maxBodyBytes = 1_000_000,
  now,
}) {
  return async (req, res) => {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > maxBodyBytes) {
        res.writeHead(413).end();
        return;
      }
      chunks.push(c);
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    const v = verifyWebhook(raw, req.headers["x-poe-signature"], secrets, { now });
    if (!v.ok) {
      res
        .writeHead(401, { "content-type": "application/json" })
        .end(JSON.stringify({ error: v.reason }));
      return;
    }
    let event;
    try {
      event = JSON.parse(raw);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const id = event.deliveryId ?? req.headers["x-poe-delivery"];
    if (id && (await seen.has(id))) {
      res.writeHead(200).end("duplicate");
      return;
    }
    try {
      await onEvent(event);
      if (id) await seen.add(id);
      res.writeHead(200).end("ok");
    } catch {
      res.writeHead(500).end();
    }
  };
}
