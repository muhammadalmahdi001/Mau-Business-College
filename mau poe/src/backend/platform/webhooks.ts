import { createHmac } from "node:crypto";
import { PoeError } from "../core/service";
import { topicMatches } from "../core/topics";
import type { Actor } from "../core/types";
import { assertSafeTarget, type IntegrationConfig } from "../runtime/integration";
import type { DomainEvent, Job, Runtime } from "../runtime/types";

export const SUBS_COL = "webhook.subs";
export const DELIVERIES_COL = "webhook.deliveries";
export const JOB_TYPE = "webhook.deliver";
const MAX_SUBS = 25;
const MAX_BODY = 256 * 1024;
const AUTO_DISABLE_AFTER = 20;
const TIMEOUT_MS = 10_000;
/** Identity events (sign-ins, password changes) are never forwarded, whatever pattern a subscription uses. */
const NEVER_FORWARD = /^identity\./;

export interface WebhookSub {
  id: string;
  url: string;
  description: string;
  events: string[];
  active: boolean;
  allowPrivateNetwork: boolean;
  createdBy: string;
  createdAt: string;
  secretVersion: number;
  previousSecretUntil?: string;
  failureStreak: number;
  disabledAt?: string;
  disabledReason?: string;
  lastDeliveryAt?: string;
  lastStatus?: "delivered" | "failed";
}
export interface DeliveryAttempt {
  at: string;
  ok: boolean;
  status: number;
  ms: number;
  error?: string;
}
export interface WebhookDelivery {
  id: string;
  subId: string;
  eventSeq: number;
  eventType: string;
  createdAt: string;
  status: "pending" | "delivered" | "failed" | "dead" | "skipped";
  attempts: DeliveryAttempt[];
  jobId?: string;
  deliveredAt?: string;
  replayOf?: string;
  body: string;
}

/** `t=<unix seconds>,v1=<hex hmac of "t.body">`. A receiver rejects a stale `t` (replay) and compares `v1` in constant time. */
export function signPayload(secret: string, body: string, tSeconds: number): string {
  return createHmac("sha256", secret).update(`${tSeconds}.${body}`).digest("hex");
}

/** What a receiver should run. Exposed so the same code is tested here and shown in the portal-integration guide. */
export function verifySignature(
  header: string,
  body: string,
  secrets: string[],
  nowSeconds: number,
  toleranceSeconds = 300,
): { ok: boolean; reason?: string } {
  const parts = Object.fromEntries(
    header.split(",").map((p) => {
      const i = p.indexOf("=");
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()] as const;
    }),
  );
  const t = Number(parts.t);
  if (!Number.isInteger(t)) return { ok: false, reason: "no timestamp" };
  if (Math.abs(nowSeconds - t) > toleranceSeconds)
    return { ok: false, reason: "timestamp outside the tolerance" };
  const sigs = header
    .split(",")
    .filter((p) => p.trim().startsWith("v1="))
    .map((p) => p.trim().slice(3));
  if (!sigs.length) return { ok: false, reason: "no signature" };
  for (const s of secrets) {
    const want = signPayload(s, body, t);
    for (const got of sigs)
      if (got.length === want.length && Buffer.from(got).equals(Buffer.from(want)))
        return { ok: true };
  }
  return { ok: false, reason: "signature does not match" };
}

/**
 * Outbound events to other systems (the main portal, a gradebook, a reporting tool). The bus already holds every event durably;
 * this service turns each event that matches a subscription into a delivery record plus a queue job, so delivery inherits the
 * queue's guarantees: leases, retries with growing delays, dead-lettering, and exactly one job per (subscription, event).
 *
 * The receiver can check each request: it carries an HMAC of the timestamp and body made with the subscription's secret. The secret
 * is derived from the install's master secret and a per-subscription counter, so nothing secret is stored, rotation is a counter
 * bump, and during a rotation both the new and the previous secret sign each request until the grace period ends.
 */
export class WebhookService {
  constructor(
    private rt: Runtime,
    private fetchImpl: typeof fetch = fetch,
  ) {}
  private now() {
    return this.rt.clock();
  }

  secretFor(sub: Pick<WebhookSub, "id">, version: number): string {
    return (
      "whsec_" +
      createHmac("sha256", Buffer.from(this.rt.keys.derive("webhook-secret")))
        .update(`${sub.id}:${version}`)
        .digest("base64url")
    );
  }

  /** Attaches the event subscriber. The handler only records and enqueues; it never calls out, so a slow receiver cannot delay event delivery to other subscribers. */
  attach(): () => void {
    return this.rt.bus.subscribe("webhooks", "*", (e) => {
      this.fanOut(e);
    });
  }

  fanOut(e: DomainEvent): number {
    if (NEVER_FORWARD.test(e.type)) return 0;
    let n = 0;
    for (const { doc: s } of this.rt.store.list<WebhookSub>(SUBS_COL, (x) => x.active)) {
      if (!s.events.some((p) => topicMatches(p, e.type))) continue;
      const id = `D-${s.id}-${e.seq}`;
      if (this.rt.store.version(DELIVERIES_COL, id)) continue;
      this.enqueue(s, e, id);
      n++;
    }
    return n;
  }

  private envelope(
    e: Pick<DomainEvent, "id" | "type" | "at" | "entity" | "data" | "seq">,
    deliveryId: string,
  ): string {
    let body = JSON.stringify({
      id: e.id,
      type: e.type,
      at: e.at,
      seq: e.seq,
      entity: e.entity ?? null,
      deliveryId,
      data: e.data,
    });
    if (Buffer.byteLength(body) > MAX_BODY)
      body = JSON.stringify({
        id: e.id,
        type: e.type,
        at: e.at,
        seq: e.seq,
        entity: e.entity ?? null,
        deliveryId,
        data: {
          truncated: true,
          reason: "payload larger than 256 KB; fetch the record from the API",
        },
      });
    return body;
  }

  private enqueue(
    s: WebhookSub,
    e: Pick<DomainEvent, "id" | "type" | "at" | "entity" | "data" | "seq">,
    id: string,
    replayOf?: string,
  ): WebhookDelivery {
    const job = this.rt.queue.enqueue({
      type: JOB_TYPE,
      input: { deliveryId: id },
      key: `webhook:${id}`,
      priority: 6,
      maxAttempts: 8,
    });
    const d: WebhookDelivery = {
      id,
      subId: s.id,
      eventSeq: e.seq,
      eventType: e.type,
      createdAt: this.now().toISOString(),
      status: "pending",
      attempts: [],
      jobId: job.id,
      replayOf,
      body: this.envelope(e, id),
    };
    this.rt.store.put(DELIVERIES_COL, id, d);
    return d;
  }

  /* ------------------------------------------------------------------ subscriptions */

  private validateUrl(raw: string, allowPrivate: boolean): string {
    let u: URL;
    try {
      u = new URL(String(raw).trim());
    } catch {
      throw new PoeError("VALIDATION", "the address is not a valid URL", 422);
    }
    if (u.username || u.password)
      throw new PoeError("VALIDATION", "the address must not contain a user name or password", 422);
    if (
      u.protocol !== "https:" &&
      !(u.protocol === "http:" && (this.rt.config.nodeEnv !== "production" || allowPrivate))
    )
      throw new PoeError("VALIDATION", "the address must use https", 422);
    return u.toString();
  }

  list() {
    return this.rt.store
      .list<WebhookSub>(SUBS_COL)
      .map((x) => this.subView(x.doc))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  private subView(s: WebhookSub) {
    const ds = this.rt.store.list<WebhookDelivery>(DELIVERIES_COL, (d) => d.subId === s.id);
    const count = (st: string) => ds.filter((d) => d.doc.status === st).length;
    return {
      ...s,
      deliveries: {
        pending: count("pending"),
        delivered: count("delivered"),
        failed: count("failed") + count("dead"),
      },
    };
  }

  create(
    by: Actor,
    input: { url: string; description?: string; events: string[]; allowPrivateNetwork?: boolean },
  ): { sub: WebhookSub; secret: string } {
    const events = [...new Set((input.events ?? []).map((e) => String(e).trim()).filter(Boolean))];
    if (!events.length) throw new PoeError("VALIDATION", "choose at least one event", 422);
    for (const e of events)
      if (!/^(\*|[a-z][a-z0-9_]*(\.([a-z0-9_]+|\*))*(\.\*)?)$/.test(e) || NEVER_FORWARD.test(e))
        throw new PoeError(
          "VALIDATION",
          `'${e}' is not an event that can be sent (use names like portfolio.submitted or portfolio.*)`,
          422,
        );
    if (this.rt.store.count(SUBS_COL) >= MAX_SUBS)
      throw new PoeError("LIMIT", `at most ${MAX_SUBS} subscriptions`, 409);
    const priv = !!input.allowPrivateNetwork;
    const url = this.validateUrl(input.url, priv);
    const id = `WH-${String(this.rt.store.nextSeq("webhook.sub")).padStart(4, "0")}`;
    const sub: WebhookSub = {
      id,
      url,
      description: String(input.description ?? "")
        .trim()
        .slice(0, 200),
      events,
      active: true,
      allowPrivateNetwork: priv,
      createdBy: by.id,
      createdAt: this.now().toISOString(),
      secretVersion: 1,
      failureStreak: 0,
    };
    this.rt.store.put(SUBS_COL, id, sub);
    this.rt.audit({
      actor: by.id,
      action: "webhook.created",
      entity: "webhook",
      entityId: id,
      data: { url, events, private: priv },
    });
    return { sub, secret: this.secretFor(sub, 1) };
  }

  update(
    by: Actor,
    id: string,
    patch: { url?: string; description?: string; events?: string[]; active?: boolean },
  ): WebhookSub {
    const s = this.get(id);
    const next = { ...s };
    if (patch.url !== undefined) next.url = this.validateUrl(patch.url, s.allowPrivateNetwork);
    if (patch.description !== undefined)
      next.description = String(patch.description).trim().slice(0, 200);
    if (patch.events !== undefined) {
      const ev = [...new Set(patch.events.map((e) => String(e).trim()).filter(Boolean))];
      if (!ev.length) throw new PoeError("VALIDATION", "choose at least one event", 422);
      next.events = ev;
    }
    if (patch.active !== undefined) {
      next.active = patch.active;
      if (patch.active) {
        next.disabledAt = undefined;
        next.disabledReason = undefined;
        next.failureStreak = 0;
      }
    }
    this.rt.store.put(SUBS_COL, id, next);
    this.rt.audit({
      actor: by.id,
      action: "webhook.updated",
      entity: "webhook",
      entityId: id,
      data: { fields: Object.keys(patch) },
    });
    return next;
  }

  remove(by: Actor, id: string): void {
    this.get(id);
    this.rt.store.delete(SUBS_COL, id);
    for (const { id: did } of this.rt.store.list<WebhookDelivery>(
      DELIVERIES_COL,
      (d) => d.subId === id,
    ))
      this.rt.store.delete(DELIVERIES_COL, did);
    this.rt.audit({ actor: by.id, action: "webhook.deleted", entity: "webhook", entityId: id });
  }

  /** New secret. The previous one keeps signing as well for `graceHours`, so the receiver can switch without dropping events. */
  rotateSecret(by: Actor, id: string, graceHours = 24): { sub: WebhookSub; secret: string } {
    const s = this.get(id);
    if (!Number.isFinite(graceHours) || graceHours < 0 || graceHours > 168)
      throw new PoeError("VALIDATION", "grace period must be 0 to 168 hours", 422);
    const next: WebhookSub = {
      ...s,
      secretVersion: s.secretVersion + 1,
      previousSecretUntil: graceHours
        ? new Date(this.now().getTime() + graceHours * 3_600_000).toISOString()
        : undefined,
    };
    this.rt.store.put(SUBS_COL, id, next);
    this.rt.audit({
      actor: by.id,
      action: "webhook.secret_rotated",
      entity: "webhook",
      entityId: id,
      data: { version: next.secretVersion, graceHours },
    });
    return { sub: next, secret: this.secretFor(next, next.secretVersion) };
  }

  get(id: string): WebhookSub {
    const s = this.rt.store.get<WebhookSub>(SUBS_COL, id);
    if (!s) throw new PoeError("NOT_FOUND", "that subscription does not exist", 404);
    return s;
  }

  deliveries(subId: string, limit = 50) {
    this.get(subId);
    return this.rt.store
      .list<WebhookDelivery>(DELIVERIES_COL, (d) => d.subId === subId)
      .map((x) => {
        const { body: _b, ...rest } = x.doc;
        return rest;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, limit);
  }

  /** Sends a `webhook.ping` through the same path as a real event so the receiver (and its signature check) can be tested. */
  ping(by: Actor, id: string): WebhookDelivery {
    const s = this.get(id);
    const seq = this.rt.store.nextSeq("webhook.ping");
    const ev = {
      id: `ping-${seq}`,
      type: "webhook.ping",
      at: this.now().toISOString(),
      seq: -seq,
      entity: undefined,
      data: { message: "test delivery", by: by.id },
    };
    return this.enqueue(s, ev, `D-${s.id}-ping${seq}`);
  }

  /** Re-sends a delivery (for example after the receiver was down longer than the retry window). The copy is a new delivery that points back to the original. */
  replay(by: Actor, deliveryId: string): WebhookDelivery {
    const d = this.rt.store.get<WebhookDelivery>(DELIVERIES_COL, deliveryId);
    if (!d) throw new PoeError("NOT_FOUND", "that delivery does not exist", 404);
    const s = this.get(d.subId);
    const n =
      this.rt.store.list<WebhookDelivery>(DELIVERIES_COL, (x) => x.replayOf === deliveryId).length +
      1;
    const id = `${deliveryId}-r${n}`;
    const parsed = JSON.parse(d.body);
    const copy = this.enqueue(
      s,
      {
        id: parsed.id,
        type: d.eventType,
        at: parsed.at,
        seq: d.eventSeq,
        entity: parsed.entity ?? undefined,
        data: parsed.data,
      },
      id,
      deliveryId,
    );
    this.rt.audit({
      actor: by.id,
      action: "webhook.replayed",
      entity: "webhook",
      entityId: s.id,
      data: { deliveryId, as: id },
    });
    return copy;
  }

  /* ------------------------------------------------------------------ delivery */

  /** Worker handler for `webhook.deliver` jobs. Throws for failures worth retrying; returns normally for success and for failures retrying cannot fix. */
  async deliver(job: Job): Promise<{ status: string }> {
    const deliveryId = (job.input as { deliveryId: string }).deliveryId;
    const d = this.rt.store.get<WebhookDelivery>(DELIVERIES_COL, deliveryId);
    if (!d) return { status: "gone" };
    if (d.status === "delivered") return { status: "already_delivered" };
    const s = this.rt.store.get<WebhookSub>(SUBS_COL, d.subId);
    if (!s) {
      this.save({ ...d, status: "skipped" });
      return { status: "subscription_removed" };
    }
    if (!s.active) {
      this.save({ ...d, status: "skipped" });
      return { status: "subscription_paused" };
    }
    const t0 = Date.now();
    const attempt: DeliveryAttempt = { at: this.now().toISOString(), ok: false, status: 0, ms: 0 };
    try {
      const url = new URL(s.url);
      const cfg: IntegrationConfig = {
        name: s.id,
        baseUrl: s.url,
        auth: { kind: "none" },
        enabled: true,
        allowPrivateNetwork: s.allowPrivateNetwork,
      };
      await assertSafeTarget(url, cfg, this.rt.config.nodeEnv);
      const tSec = Math.floor(this.now().getTime() / 1000);
      const sigs = [`v1=${signPayload(this.secretFor(s, s.secretVersion), d.body, tSec)}`];
      if (
        s.previousSecretUntil &&
        Date.parse(s.previousSecretUntil) > this.now().getTime() &&
        s.secretVersion > 1
      )
        sigs.push(`v1=${signPayload(this.secretFor(s, s.secretVersion - 1), d.body, tSec)}`);
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
      try {
        const r = await this.fetchImpl(url, {
          method: "POST",
          redirect: "manual",
          signal: ctl.signal,
          body: d.body,
          headers: {
            "Content-Type": "application/json",
            "User-Agent": "MeasurPoE-Webhooks/1",
            "X-Poe-Event": d.eventType,
            "X-Poe-Delivery": d.id,
            "X-Poe-Signature": `t=${tSec},${sigs.join(",")}`,
          },
        });
        attempt.status = r.status;
        attempt.ok = r.status >= 200 && r.status < 300;
        try {
          await r.arrayBuffer();
        } catch {
          /* body not needed */
        }
        if (r.status === 410) {
          attempt.error = "receiver answered 410 Gone";
          this.finishFailure(
            s,
            d,
            attempt,
            t0,
            true,
            "receiver answered 410 Gone, so the subscription was paused",
          );
          return { status: "gone" };
        }
      } finally {
        clearTimeout(timer);
      }
    } catch (e: any) {
      attempt.error = e?.name === "AbortError" ? "timeout" : String(e?.message ?? e).slice(0, 160);
    }
    attempt.ms = Date.now() - t0;
    if (attempt.ok) {
      this.save({
        ...d,
        status: "delivered",
        attempts: [...d.attempts, attempt],
        deliveredAt: attempt.at,
      });
      this.rt.store.put(SUBS_COL, s.id, {
        ...this.get(s.id),
        failureStreak: 0,
        lastDeliveryAt: attempt.at,
        lastStatus: "delivered",
      });
      return { status: "delivered" };
    }
    const retryable =
      attempt.status === 0 ||
      attempt.status >= 500 ||
      attempt.status === 408 ||
      attempt.status === 429;
    if (retryable && job.attempts < job.maxAttempts) {
      this.save({ ...d, attempts: [...d.attempts, attempt] });
      throw new PoeError(
        "WEBHOOK_RETRY",
        `receiver ${attempt.status || "unreachable"}${attempt.error ? `: ${attempt.error}` : ""}`,
        503,
      );
    }
    this.finishFailure(s, d, attempt, t0, false);
    return { status: retryable ? "dead" : "rejected" };
  }

  private finishFailure(
    s: WebhookSub,
    d: WebhookDelivery,
    attempt: DeliveryAttempt,
    _t0: number,
    pause: boolean,
    reason?: string,
  ): void {
    attempt.ms ||= 0;
    this.save({ ...d, status: pause ? "failed" : "dead", attempts: [...d.attempts, attempt] });
    const cur = this.get(s.id);
    const streak = cur.failureStreak + 1;
    const disable = pause || streak >= AUTO_DISABLE_AFTER;
    this.rt.store.put(SUBS_COL, s.id, {
      ...cur,
      failureStreak: streak,
      lastDeliveryAt: attempt.at,
      lastStatus: "failed",
      ...(disable && cur.active
        ? {
            active: false,
            disabledAt: attempt.at,
            disabledReason: reason ?? `${streak} deliveries in a row failed`,
          }
        : {}),
    });
    if (disable && cur.active)
      this.rt.bus.publish(
        "webhook.disabled",
        { subscriptionId: s.id, reason: reason ?? `${streak} deliveries in a row failed` },
        { actor: "system:webhooks", entity: { kind: "webhook", id: s.id } },
      );
  }
  private save(d: WebhookDelivery): void {
    this.rt.store.put(DELIVERIES_COL, d.id, d);
  }

  /** Removes old finished deliveries. Pending ones are always kept. */
  prune(olderThanDays: number): number {
    const cutoff = new Date(this.now().getTime() - olderThanDays * 86_400_000).toISOString();
    let n = 0;
    for (const { id, doc } of this.rt.store.list<WebhookDelivery>(
      DELIVERIES_COL,
      (d) => d.status !== "pending" && d.createdAt < cutoff,
    )) {
      void doc;
      this.rt.store.delete(DELIVERIES_COL, id);
      n++;
    }
    return n;
  }
}
