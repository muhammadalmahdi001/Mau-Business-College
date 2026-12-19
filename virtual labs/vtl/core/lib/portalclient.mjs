// Outbound connector to the main school portal: signed, idempotent, ordered batches of VTL events with retry, circuit breaker and dead-lettering.
import crypto from "node:crypto";
import { signRequest, PORTAL_SECRET } from "../portal.mjs";
import { listEvents, PUBLISHED } from "../events.mjs";
import { VErr, sha } from "../util.mjs";
export const COOLDOWN_MS = 300000,
  OPEN_AFTER = 5;
export const freshState = () => ({
  cursor: 0,
  consecutiveFailures: 0,
  circuit: { state: "closed", openedAt: null },
  retries: {},
  deadLetters: [],
  delivered: 0,
  lastError: null,
  lastSuccessAt: null,
  lastBatchId: null,
});
export function checkTarget(baseUrl, { allowInsecureLocal = false, allowPrivate = false } = {}) {
  let u;
  try {
    u = new URL(baseUrl);
  } catch {
    throw new VErr("portal base URL is not a valid URL");
  }
  const host = u.hostname,
    loop = ["localhost", "127.0.0.1", "[::1]"].includes(host),
    priv =
      loop || /^(10\.|192\.168\.|169\.254\.)/.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && loop && allowInsecureLocal))
    throw new VErr(
      "the portal connector requires https (plain http only for loopback with allowInsecureLocal)",
    );
  if (priv && !(allowPrivate || (loop && allowInsecureLocal)))
    throw new VErr(
      `${host} is a private address: set allowPrivate=yes if the portal really is on your internal network`,
    );
  if (u.username || u.password) throw new VErr("put credentials in the secret, not in the URL");
  return u;
}
async function send(
  fetchImpl,
  url,
  { method, path, body = "", secret, idem, timeoutMs = 8000, now },
) {
  const ts = String(Math.floor(now / 1000)),
    sig = signRequest(secret, ts, method, path, body),
    ac = new AbortController(),
    t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetchImpl(url, {
      method,
      body: method === "GET" ? undefined : body,
      redirect: "error",
      signal: ac.signal,
      headers: {
        "content-type": "application/json",
        "x-vtl-timestamp": ts,
        "x-vtl-signature": sig,
        "user-agent": "VTL-portal-connector/1",
        ...(idem ? { "idempotency-key": idem } : {}),
      },
    });
    const text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: r.status, json, text: text.slice(0, 300), date: r.headers.get("date") };
  } catch (e) {
    return { status: 0, error: e.name === "AbortError" ? "timeout" : e.message };
  } finally {
    clearTimeout(t);
  }
}
export async function handshake({
  baseUrl,
  healthPath = "/vtl/health",
  secret = PORTAL_SECRET(),
  fetchImpl = fetch,
  now = Date.now(),
  ...opts
}) {
  const u = checkTarget(baseUrl, opts),
    r = await send(fetchImpl, new URL(healthPath, u), {
      method: "GET",
      path: healthPath,
      secret,
      now,
    });
  if (r.status === 0) return { ok: false, reason: `portal unreachable: ${r.error}` };
  if (r.status === 401 || r.status === 403)
    return {
      ok: false,
      reason:
        "portal rejected our signature: the shared secret differs or the clocks disagree by more than the replay window",
    };
  if (r.status >= 400) return { ok: false, reason: `portal answered HTTP ${r.status}` };
  const theirs = r.date ? Date.parse(r.date) : r.json?.time ? Date.parse(r.json.time) : null,
    skew = theirs ? Math.round((theirs - now) / 1000) : null;
  return {
    ok: true,
    portalVersion: r.json?.version ?? null,
    clockSkewSeconds: skew,
    warnings:
      skew !== null && Math.abs(skew) > 120
        ? [
            `clock differs by ${skew}s: signed requests are rejected beyond 300s, fix NTP on one side`,
          ]
        : [],
  };
}
export async function pushEvents({
  store,
  state,
  baseUrl,
  eventsPath = "/vtl/events",
  secret = PORTAL_SECRET(),
  batchSize = 50,
  maxBatches = 5,
  maxClientErrors = 3,
  fetchImpl = fetch,
  now = Date.now(),
  ...opts
}) {
  const u = checkTarget(baseUrl, opts),
    log = [],
    head0 = listEvents(store, 0, 1).head;
  if (state.circuit.state === "open") {
    if (now - state.circuit.openedAt < COOLDOWN_MS)
      return {
        sent: 0,
        skipped: `circuit open since ${new Date(state.circuit.openedAt).toISOString()}: waiting ${Math.ceil((COOLDOWN_MS - (now - state.circuit.openedAt)) / 1000)}s before one trial batch`,
        log,
      };
    state.circuit.state = "half-open";
    log.push("circuit half-open: sending one trial batch");
  }
  let sent = 0;
  for (let b = 0; b < maxBatches; b++) {
    const { events, head } = listEvents(store, state.cursor, batchSize * 4);
    if (!events.length) break;
    const batch = [];
    let lastSeq = state.cursor;
    for (const e of events) {
      lastSeq = e.seq;
      if (PUBLISHED.has(e.type)) batch.push(e);
      if (batch.length >= batchSize) break;
    }
    if (!batch.length) {
      state.cursor = lastSeq;
      continue;
    }
    const from = batch[0].seq,
      to = batch.at(-1).seq,
      batchId = sha(`${from}-${to}-${batch.map((e) => e.digest).join("")}`).slice(0, 16),
      body = JSON.stringify({
        source: "vtl",
        batchId,
        fromSeq: from,
        toSeq: to,
        count: batch.length,
        events: batch,
      }),
      r = await send(fetchImpl, new URL(eventsPath, u), {
        method: "POST",
        path: eventsPath,
        body,
        secret,
        idem: batchId,
        now,
      });
    state.lastBatchId = batchId;
    if ((r.status >= 200 && r.status < 300) || r.status === 409) {
      state.cursor = Math.max(lastSeq, to);
      state.delivered += batch.length;
      sent += batch.length;
      state.consecutiveFailures = 0;
      state.circuit = { state: "closed", openedAt: null };
      state.lastError = null;
      state.lastSuccessAt = new Date(now).toISOString();
      delete state.retries[batchId];
      log.push(
        `batch ${batchId}: seq ${from}-${to} (${batch.length} events) ${r.status === 409 ? "already known to the portal" : "accepted"}`,
      );
      continue;
    }
    if (r.status === 401 || r.status === 403) {
      state.lastError = `portal rejected the signature (HTTP ${r.status}): check the shared secret and clocks`;
      log.push(state.lastError);
      return { sent, stopped: "authentication", log };
    }
    if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) {
      const n = (state.retries[batchId] = (state.retries[batchId] || 0) + 1);
      log.push(
        `batch ${batchId}: portal refused with HTTP ${r.status} (${r.text.slice(0, 80)}) attempt ${n}/${maxClientErrors}`,
      );
      if (n >= maxClientErrors) {
        state.deadLetters.push({
          fromSeq: from,
          toSeq: to,
          batchId,
          status: r.status,
          reason: r.text.slice(0, 120),
          at: new Date(now).toISOString(),
        });
        state.cursor = Math.max(lastSeq, to);
        delete state.retries[batchId];
        log.push(
          `batch ${batchId} dead-lettered (will not be retried automatically; use replay after fixing the portal)`,
        );
        continue;
      }
      state.lastError = `HTTP ${r.status}`;
      return { sent, stopped: "portal refused batch", log };
    }
    state.consecutiveFailures++;
    state.retries[batchId] = (state.retries[batchId] || 0) + 1;
    state.lastError = r.status === 0 ? `network: ${r.error}` : `HTTP ${r.status}`;
    log.push(
      `batch ${batchId}: ${state.lastError} (failure ${state.consecutiveFailures}/${OPEN_AFTER})`,
    );
    if (state.circuit.state === "half-open" || state.consecutiveFailures >= OPEN_AFTER) {
      state.circuit = { state: "open", openedAt: now };
      log.push("circuit opened: pausing for 5 minutes");
    }
    return { sent, stopped: "portal unavailable", log };
  }
  return { sent, log };
}
export const lag = (store, state) => {
  const head = listEvents(store, 0, 1).head;
  return { head, cursor: state.cursor, behind: Math.max(0, head - state.cursor) };
};
export const replayDead = (state) => {
  if (!state.deadLetters.length) return 0;
  const n = state.deadLetters.length;
  state.cursor = Math.min(...state.deadLetters.map((d) => d.fromSeq)) - 1;
  state.deadLetters = [];
  return n;
};
void crypto;
