// Reliable event exchange on top of SQLite: unique event ids, idempotent publish, signed delivery with exponential
// backoff + jitter, dead-letter after N attempts, acknowledgements, replay protection, and an audit trail. No broker
// is introduced: volumes here are classroom/campus scale and every event is already durable in the store.
import { check } from "../../shared/utilities/schema.mjs";
import { signBody, verifyBody, sha256, hmacHex } from "../../shared/utilities/sig.mjs";
import { envelope, data as dataSchemas } from "../../shared/schemas/definitions.mjs";
import { checkRules, project } from "../data-exchange/exchange.mjs";
import { HttpError } from "../sso/sso.mjs";
import { SecretBox } from "../secrets/secretbox.mjs";

export class EventBus {
  constructor({
    cfg,
    store,
    audit,
    log,
    fetchFn = fetch,
    clock = () => Date.now(),
    rand = Math.random,
    box = new SecretBox(null),
  }) {
    this.cfg = cfg;
    this.s = store;
    this.audit = audit;
    this.log = log;
    this.f = fetchFn;
    this.now = clock;
    this.rand = rand;
    this.timer = null;
    this.busy = false;
    this.box = box;
    this.afterAccept = null;
    this.onReject = null;
  }

  validate(env) {
    const e1 = check(envelope, env);
    if (!e1.ok) throw new HttpError(400, "event envelope invalid", { errors: e1.errors });
    const e2 = check(dataSchemas[env.type], env.data);
    if (!e2.ok) throw new HttpError(400, `data invalid for ${env.type}`, { errors: e2.errors });
  }

  // Signed ingest for service-to-service sources (vbl | vtl | portal).
  verifySource(source, headers, rawBody) {
    const secret = this.cfg.secrets.eventSources[source];
    const v = verifyBody(
      secret,
      { timestamp: headers["x-mau-timestamp"], signature: headers["x-mau-signature"] },
      rawBody,
      { windowSec: this.cfg.bus.replayWindowSec, now: this.now() },
    );
    if (!v.ok) {
      const skew = /replay window/.test(v.reason)
        ? Math.round(Number(headers["x-mau-timestamp"]) - this.now() / 1000)
        : undefined; // INT-164: tell the sender how far off its clock is
      this.audit.record(`source:${source}`, "event.rejected", null, {
        reason: v.reason,
        ...(skew !== undefined ? { skew_sec: skew } : {}),
      });
      this.onReject?.(v.reason);
      throw new HttpError(
        401,
        `event signature rejected: ${v.reason}`,
        skew !== undefined
          ? {
              skew_sec: skew,
              hint:
                "check the sender clock (NTP); the allowed window is " +
                this.cfg.bus.replayWindowSec +
                " seconds",
            }
          : {},
      );
    }
    const sigKey = sha256(`${source}|${headers["x-mau-signature"]}`);
    const nowSec = Math.floor(this.now() / 1000);
    if (this.s.get("SELECT 1 AS x FROM nonces WHERE nonce=?", sigKey)) {
      this.audit.record(`source:${source}`, "event.replay_rejected", null, {
        sig: sigKey.slice(0, 12),
      });
      this.onReject?.("replay");
      throw new HttpError(409, "replayed request refused", { code: "replay_detected" });
    }
    this.s.run("DELETE FROM nonces WHERE seen_at < ?", nowSec - this.cfg.bus.replayWindowSec * 2);
    if (this.s.get("SELECT COUNT(*) n FROM nonces").n >= this.cfg.nonceMax) {
      this.onReject?.("replay_store_full");
      throw new HttpError(503, "replay protection store is full; retry later", {
        code: "replay_store_full",
      });
    } // INT-164: fail closed rather than stop remembering
    this.s.run("INSERT INTO nonces(nonce, seen_at) VALUES (?,?)", sigKey, nowSec);
  }

  publish(env, actor = "system") {
    this.validate(env);
    checkRules(this.s, env, { requireUnitRef: !!this.cfg.requireUnitRef });
    return this.s.tx(() => {
      const dup = this.s.get(
        "SELECT seq, payload_sha256 FROM events WHERE event_id=?",
        env.event_id,
      );
      const body = JSON.stringify(env),
        h = sha256(body);
      if (dup) {
        if (dup.payload_sha256 !== h)
          throw new HttpError(409, "event_id already used with different content", {
            code: "event_id_conflict",
          });
        this.audit.record(actor, "event.duplicate", env.event_id, {
          type: env.type,
          source: env.source,
        });
        return { duplicate: true, seq: dup.seq, event_id: env.event_id };
      }
      const t = new Date(this.now()).toISOString();
      const r = this.s.run(
        "INSERT INTO events(event_id,type,source,institution_code,occurred_at,received_at,payload,payload_sha256) VALUES (?,?,?,?,?,?,?,?)",
        env.event_id,
        env.type,
        env.source,
        env.institution_code,
        env.occurred_at,
        t,
        body,
        h,
      );
      const seq = Number(r.lastInsertRowid),
        proj = project(this.s, env, seq);
      if (this.afterAccept) this.afterAccept(env); // INT-134: portal lifecycle events update the identity map inside the same transaction
      for (const sub of this.s.all("SELECT name, types FROM subscriptions WHERE active=1"))
        if (JSON.parse(sub.types).includes(env.type))
          this.s.run(
            "INSERT OR IGNORE INTO deliveries(event_seq, subscription, next_attempt_at) VALUES (?,?,?)",
            seq,
            sub.name,
            this.now(),
          );
      this.audit.record(actor, "event.accepted", env.event_id, {
        type: env.type,
        source: env.source,
        seq,
        record_kind: proj.kind,
        stored: proj.stored,
      });
      return {
        duplicate: false,
        seq,
        event_id: env.event_id,
        record_kind: proj.kind,
        stored: proj.stored,
      };
    });
  }

  list(p, { after = 0, type, limit = 100 } = {}) {
    const where = ["seq>?"],
      a = [+after || 0];
    if (p.role !== "platform_admin") {
      where.push("institution_code=?");
      a.push(p.institution_code);
    }
    if (type) {
      where.push("type=?");
      a.push(type);
    }
    return this.s.all(
      `SELECT seq, event_id, type, source, institution_code, occurred_at, received_at FROM events WHERE ${where.join(" AND ")} ORDER BY seq LIMIT ?`,
      ...a,
      Math.min(500, +limit || 100),
    );
  }

  // ---- subscriptions & delivery ---------------------------------------------------------------------------------
  subscribe(b, actor) {
    const u = new URL(b.url);
    if (!["http:", "https:"].includes(u.protocol)) throw new HttpError(400, "url must be http(s)");
    this.s.run(
      "INSERT INTO subscriptions(name,url,secret,types,created_at) VALUES (?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET url=excluded.url, secret=excluded.secret, types=excluded.types, active=1",
      b.name,
      b.url,
      this.box.seal(b.secret),
      JSON.stringify(b.types),
      new Date(this.now()).toISOString(),
    );
    // back-fill: a new subscriber is not sent history; it can pull via GET /events?after=
    this.audit.record(actor, "subscription.upserted", b.name, { url: b.url, types: b.types });
    return { name: b.name, url: b.url, types: b.types };
  }
  listSubscriptions() {
    return this.s
      .all("SELECT name, url, types, active, created_at FROM subscriptions ORDER BY name")
      .map((r) => ({
        name: r.name,
        url: r.url,
        types: JSON.parse(r.types),
        active: !!r.active,
        created_at: r.created_at,
      }));
  } // never returns the secret
  backoff(attempts) {
    const base = Math.min(this.cfg.bus.maxDelayMs, this.cfg.bus.baseDelayMs * 2 ** (attempts - 1));
    return Math.round(base * (0.8 + this.rand() * 0.4));
  }
  async deliverOne(d) {
    const sub = this.s.get("SELECT * FROM subscriptions WHERE name=?", d.subscription),
      ev = this.s.get("SELECT * FROM events WHERE seq=?", d.event_seq);
    const body = ev.payload,
      { timestamp, signature } = signBody(
        this.box.open(sub.secret),
        body,
        Math.floor(this.now() / 1000),
      );
    let ok = false,
      err = null;
    try {
      const res = await this.f(sub.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Mau-Event-Id": ev.event_id,
          "X-Mau-Event-Type": ev.type,
          "X-Mau-Timestamp": timestamp,
          "X-Mau-Signature": signature,
          "Idempotency-Key": ev.event_id,
        },
        body,
        signal: AbortSignal.timeout(10000),
      });
      await res.arrayBuffer().catch(() => {});
      ok = res.status >= 200 && res.status < 300;
      if (!ok) err = `HTTP ${res.status}`;
    } catch (e) {
      err = e.cause?.code || e.name || String(e.message);
    }
    const attempts = d.attempts + 1;
    if (ok) {
      this.s.run(
        "UPDATE deliveries SET status='delivered', attempts=?, acked_at=?, last_error=NULL WHERE id=?",
        attempts,
        new Date(this.now()).toISOString(),
        d.id,
      );
      this.audit.record("bus", "delivery.ok", ev.event_id, {
        subscription: d.subscription,
        attempts,
      });
      return "delivered";
    }
    if (attempts >= this.cfg.bus.maxAttempts) {
      this.s.run(
        "UPDATE deliveries SET status='dead', attempts=?, last_error=? WHERE id=?",
        attempts,
        err,
        d.id,
      );
      this.audit.record("bus", "delivery.dead_letter", ev.event_id, {
        subscription: d.subscription,
        attempts,
        error: err,
      });
      this.log.warn("delivery dead-lettered", {
        event: ev.event_id,
        subscription: d.subscription,
        error: err,
      });
      return "dead";
    }
    this.s.run(
      "UPDATE deliveries SET attempts=?, last_error=?, next_attempt_at=? WHERE id=?",
      attempts,
      err,
      this.now() + this.backoff(attempts),
      d.id,
    );
    return "retry";
  }
  async tick() {
    if (this.busy) return { skipped: true };
    this.busy = true;
    const out = { delivered: 0, retry: 0, dead: 0 };
    try {
      for (const d of this.s.all(
        "SELECT * FROM deliveries WHERE status='pending' AND next_attempt_at<=? ORDER BY id LIMIT 50",
        this.now(),
      ))
        out[await this.deliverOne(d)]++;
    } finally {
      this.busy = false;
    }
    return out;
  }
  deadLetters() {
    return this.s.all(
      "SELECT d.id, d.subscription, d.attempts, d.last_error, e.event_id, e.type FROM deliveries d JOIN events e ON e.seq=d.event_seq WHERE d.status='dead' ORDER BY d.id LIMIT 200",
    );
  }
  requeue(id, actor) {
    const r = this.s.run(
      "UPDATE deliveries SET status='pending', attempts=0, next_attempt_at=?, last_error=NULL WHERE id=? AND status='dead'",
      this.now(),
      id,
    );
    if (!r.changes) throw new HttpError(404, "no such dead-letter");
    this.audit.record(actor, "delivery.requeued", String(id));
    return { requeued: id };
  }
  ack(eventId, subscription, actor) {
    const r = this.s.run(
      "UPDATE deliveries SET status='delivered', acked_at=? WHERE subscription=? AND event_seq=(SELECT seq FROM events WHERE event_id=?)",
      new Date(this.now()).toISOString(),
      subscription,
      eventId,
    );
    if (!r.changes) throw new HttpError(404, "no such delivery");
    this.audit.record(actor, "delivery.acked", eventId, { subscription });
    return { acknowledged: eventId, subscription };
  }
  stats() {
    return {
      events: this.s.get("SELECT COUNT(*) n FROM events").n,
      pending: this.s.get("SELECT COUNT(*) n FROM deliveries WHERE status='pending'").n,
      delivered: this.s.get("SELECT COUNT(*) n FROM deliveries WHERE status='delivered'").n,
      dead: this.s.get("SELECT COUNT(*) n FROM deliveries WHERE status='dead'").n,
    };
  }
  start() {
    this.timer = setInterval(
      () => this.tick().catch((e) => this.log.error("bus tick failed", { error: e.message })),
      this.cfg.bus.tickMs,
    );
    this.timer.unref();
  }
  stop() {
    clearInterval(this.timer);
  }
}

// Pulls VTL's own signed portal event feed (GET /api/v1/portal/events, VTL's existing contract) with VTL's HMAC scheme.
// Every VTL event is kept as a raw reference record (kind "vtl_event"). Only events that carry EVERYTHING a contract requires are
// also relayed as contract events; nothing is ever invented. Today that is `assessment.decision` (learner/task, version, decision,
// assessor = event actor) -> `assessment.result` of kind competency_decision. `submission.create` is NOT relayed as evidence.reference:
// VTL publishes only a 12-character hash prefix, and the contract requires the full SHA-256 and a verifiable owner/version.
export class VtlPoller {
  constructor({ cfg, store, bus, audit, log, registry, fetchFn = fetch }) {
    this.cfg = cfg;
    this.s = store;
    this.bus = bus;
    this.audit = audit;
    this.log = log;
    this.reg = registry;
    this.f = fetchFn;
    this.timer = null;
    this.failures = 0;
    this.stats = {
      runs: 0,
      failures: 0,
      stored: 0,
      relayed: 0,
      skipped: 0,
      last_ok_at: null,
      last_error: null,
    };
  }
  sign(method, path, body = "") {
    const ts = String(Math.floor(Date.now() / 1000));
    return {
      "X-VTL-Timestamp": ts,
      "X-VTL-Signature": hmacHex(this.cfg.secrets.vtlPortal, `${ts}.${method}.${path}.${body}`),
    };
  }
  identity(id) {
    return this.s.get(
      "SELECT unified_id, institution_code FROM identities WHERE unified_id=? OR vtl_user_id=?",
      id,
      id,
    );
  }
  map(ev) {
    if (ev.type !== "assessment.decision") return null;
    const d = ev.data || {},
      [learner, task] = String(d.ref || "").split("/"),
      L = this.identity(learner),
      A = this.identity(ev.actor);
    if (!L || !A || !task || !["competent", "resubmit"].includes(d.decision)) return null;
    return {
      inst: L.institution_code,
      type: "assessment.result",
      data: {
        unified_id: L.unified_id,
        source_assessment_id: `${task}@v${d.v ?? 0}:${ev.id}`,
        result_kind: "competency_decision",
        outcome: d.decision === "competent" ? "competent" : "not_yet_competent",
        assessor_unified_id: A.unified_id,
        decided_at: ev.at,
        official: false,
      },
    };
  }
  // INT-161 (PRD-FLW-04, contract-ready): today VTL's submission.create event carries only a 12-character hash prefix, which the contract refuses.
  // The moment VTL emits the FULL 64-hex hash (data.sha256, or data.sha when it is 64 long) with the task and version, this relays it as an
  // evidence.reference owned by the submitting learner. Nothing is guessed: a prefix, a missing version or an unknown learner is skipped.
  mapEvidence(ev) {
    if (ev.type !== "submission.create") return null;
    const d = ev.data || {},
      full = [d.sha256, d.sha].find((h) => /^[a-f0-9]{64}$/.test(String(h || ""))),
      L = this.identity(ev.actor);
    if (
      !full ||
      !L ||
      !d.ref ||
      !Number.isInteger(d.v) ||
      d.v < 1 ||
      !/^[A-Za-z0-9_.:@/-]{1,100}$/.test(String(d.ref))
    )
      return null;
    return {
      inst: L.institution_code,
      data: {
        unified_id: L.unified_id,
        source_evidence_id: `${L.unified_id}:${d.ref}`.slice(0, 128),
        version: d.v,
        sha256: full,
        submitted_at: ev.at,
        decision: "pending",
      },
    };
  }
  // PRD-FLW-08 (INT-136): every outcome is counted, failures back off, and the cursor can be inspected and repaired.
  cursor() {
    return +(this.s.get("SELECT value FROM cursors WHERE name='vtl.events'")?.value || 0);
  }
  repairCursor(value, actor = "system") {
    const v = Math.floor(+value);
    if (!Number.isFinite(v) || v < 0)
      throw new HttpError(400, "cursor must be a whole number >= 0");
    const was = this.cursor();
    this.s.run(
      "INSERT INTO cursors(name,value) VALUES ('vtl.events',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
      String(v),
    );
    this.audit.record(actor, "poller.cursor_repaired", "vtl.events", { from: was, to: v });
    return { cursor: v, previous: was };
  }
  async pollOnce() {
    this.stats.runs++;
    let r;
    try {
      r = await this.pollInner();
    } catch (e) {
      r = { ok: false, reason: `poll_error: ${e.message}` };
    }
    if (r.ok) {
      this.failures = 0;
      this.stats.stored += r.stored;
      this.stats.relayed += r.relayed;
      this.stats.skipped += r.skipped;
      this.stats.last_ok_at = new Date().toISOString();
      this.stats.last_error = null;
    } else {
      this.failures++;
      this.stats.failures++;
      this.stats.last_error = r.reason;
    }
    return r;
  }
  async pollInner() {
    const cur = +(this.s.get("SELECT value FROM cursors WHERE name='vtl.events'")?.value || 0),
      path = `/api/v1/portal/events?after=${cur}&limit=200`;
    let res;
    try {
      res = await this.f(`${this.cfg.vtl.url}${this.cfg.vtl.base}${path}`, {
        headers: this.sign("GET", path),
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      return { ok: false, reason: "vtl_unavailable" };
    }
    if (res.status !== 200) return { ok: false, reason: `vtl_http_${res.status}` };
    const j = await res.json();
    let stored = 0,
      relayed = 0,
      skipped = 0,
      last = cur;
    for (const ev of j.events || []) {
      last = ev.seq;
      const A = this.identity(ev.actor);
      const r = this.s.run(
        "INSERT OR IGNORE INTO records(kind,rkey,institution_code,unified_id,source,payload,created_at) VALUES ('vtl_event',?,?,?,'vtl',?,?)",
        ev.id,
        A?.institution_code || "UNMAPPED",
        A?.unified_id ?? null,
        JSON.stringify(ev),
        new Date().toISOString(),
      );
      stored += r.changes ? 1 : 0;
      const me = this.mapEvidence(ev);
      if (me) {
        try {
          this.bus.publish(
            {
              event_id: `vtl-evd-${ev.id}`,
              type: "evidence.reference",
              version: "v1",
              source: "vtl",
              occurred_at: ev.at,
              institution_code: me.inst,
              data: me.data,
            },
            "poller:vtl",
          );
          relayed++;
        } catch (e) {
          skipped++;
          this.log.warn("vtl evidence not relayed", { id: ev.id, error: e.message });
        }
        continue;
      }
      const m = this.map(ev);
      if (!m) {
        skipped++;
        continue;
      }
      try {
        this.bus.publish(
          {
            event_id: `vtl-${ev.id}`,
            type: m.type,
            version: "v1",
            source: "vtl",
            occurred_at: ev.at,
            institution_code: m.inst,
            data: m.data,
          },
          "poller:vtl",
        );
        relayed++;
      } catch (e) {
        skipped++;
        this.log.warn("vtl event not relayed", { id: ev.id, error: e.message });
      }
    }
    this.s.run(
      "INSERT INTO cursors(name,value) VALUES ('vtl.events',?) ON CONFLICT(name) DO UPDATE SET value=excluded.value",
      String(last),
    );
    return { ok: true, stored, relayed, skipped, cursor: last, head: j.head };
  }
  start() {
    if (this.timer) return;
    const every = this.cfg.bus.pollIntervalMs;
    const tick = async () => {
      try {
        await this.pollOnce();
      } catch {
        this.failures++;
        this.stats.failures++;
      }
      this.timer = setTimeout(tick, Math.min(300000, every * 2 ** Math.min(this.failures, 5)));
      this.timer.unref();
    };
    this.timer = setTimeout(tick, every);
    this.timer.unref();
  }
  stop() {
    clearTimeout(this.timer);
    this.timer = null;
  }
}
