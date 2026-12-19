// Realtime hub. Topics (job:<id>, run:<id>, model:<name>, user:<id>) keep a replay ring so a client that connects
// late, or reconnects, can ask for everything after a sequence number. Subscribers are WebSocket peers or SSE
// writers; slow consumers are detected through the socket's write buffer and dropped rather than allowed to grow
// memory without bound. Authorisation is delegated to a callback supplied by the application.
import { safeStringify } from "./codec.mjs";

export class Hub {
  constructor({
    replay = 400,
    maxBuffered = 1 << 20,
    maxSubsPerSocket = 40,
    authorize = () => true,
    idleTopicMs = 10 * 60 * 1000,
  } = {}) {
    Object.assign(this, { replay, maxBuffered, maxSubsPerSocket, authorize, idleTopicMs });
    this.topics = new Map();
    this.subs = new Map();
    this.sockets = new Set();
    this.published = 0;
    this.dropped = 0;
    this.sweeper = setInterval(() => this.sweep(), 60000);
    this.sweeper.unref();
  }

  topic(name) {
    let t = this.topics.get(name);
    if (!t) {
      t = { seq: 0, ring: [], touched: Date.now() };
      this.topics.set(name, t);
    }
    return t;
  }

  publish(topic, type, data = {}) {
    const t = this.topic(topic);
    const evt = { topic, seq: ++t.seq, type, ts: Date.now(), data };
    t.ring.push(evt);
    if (t.ring.length > this.replay) t.ring.splice(0, t.ring.length - this.replay);
    t.touched = evt.ts;
    this.published++;
    const set = this.subs.get(topic);
    if (set) for (const sub of [...set]) this.deliver(sub, evt);
    return evt.seq;
  }

  deliver(sub, evt) {
    if (sub.closed) return;
    if (sub.peer && sub.peer.buffered > this.maxBuffered) {
      this.dropped++;
      sub.peer.sendJson({
        t: "lag",
        topic: evt.topic,
        message: "You are consuming events too slowly; reconnect and request a replay.",
      });
      this.unsubscribe(evt.topic, sub);
      return;
    }
    try {
      sub.send(evt);
    } catch {
      this.unsubscribe(evt.topic, sub);
    }
  }

  // Replays retained events with seq > since, then streams new ones. Returns a handle with a close() method.
  subscribe(topic, sink, { since = 0, peer = null } = {}) {
    const t = this.topic(topic);
    const sub = { send: sink, peer, closed: false, topic };
    const set = this.subs.get(topic) || new Set();
    set.add(sub);
    this.subs.set(topic, set);
    const missed = since < t.seq ? t.ring.filter((e) => e.seq > since) : [];
    const gap = t.ring.length && since && since < t.ring[0].seq - 1;
    for (const e of missed) this.deliver(sub, e);
    return {
      gap: !!gap,
      replayed: missed.length,
      seq: t.seq,
      close: () => this.unsubscribe(topic, sub),
    };
  }

  unsubscribe(topic, sub) {
    sub.closed = true;
    const set = this.subs.get(topic);
    if (set) {
      set.delete(sub);
      if (!set.size) this.subs.delete(topic);
    }
  }

  history(topic, since = 0, limit = 200) {
    const t = this.topics.get(topic);
    return t ? t.ring.filter((e) => e.seq > since).slice(-limit) : [];
  }

  last(topic, type) {
    const t = this.topics.get(topic);
    if (!t) return null;
    for (let i = t.ring.length - 1; i >= 0; i--)
      if (!type || t.ring[i].type === type) return t.ring[i];
    return null;
  }

  // Server-sent events for plain HTTP clients (same replay semantics through Last-Event-ID or ?since=).
  attachSse(topic, stream, { since = 0 } = {}) {
    const handle = this.subscribe(
      topic,
      (e) => stream.write(e.type, { seq: e.seq, ts: e.ts, ...e.data }),
      { since },
    );
    return handle;
  }

  // WebSocket protocol:
  //   client -> {t:'sub', topic, since?}   {t:'unsub', topic}   {t:'ping'}
  //   server -> {t:'subscribed', topic, seq, replayed, gap}   {t:'event', topic, seq, type, ts, data}   {t:'error', ...}
  attachSocket(ws, user) {
    const mine = new Map();
    this.sockets.add(ws);
    ws.sendJson({ t: "hello", user: { id: user.id, role: user.role }, serverTime: Date.now() });
    ws.on("message", (raw, binary) => {
      if (binary) return;
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        ws.sendJson({ t: "error", message: "Messages must be JSON" });
        return;
      }
      if (msg.t === "ping") {
        ws.sendJson({ t: "pong", at: msg.at ?? null, serverTime: Date.now() });
        return;
      }
      if (msg.t === "sub") {
        const topic = String(msg.topic || "");
        if (!/^[a-z]+:[A-Za-z0-9._:-]{1,96}$/.test(topic)) {
          ws.sendJson({ t: "error", topic, message: "Invalid topic" });
          return;
        }
        if (mine.has(topic)) {
          ws.sendJson({
            t: "subscribed",
            topic,
            seq: this.topic(topic).seq,
            replayed: 0,
            already: true,
          });
          return;
        }
        if (mine.size >= this.maxSubsPerSocket) {
          ws.sendJson({
            t: "error",
            topic,
            message: `At most ${this.maxSubsPerSocket} subscriptions per connection`,
          });
          return;
        }
        if (!this.authorize(user, topic)) {
          ws.sendJson({ t: "error", topic, message: "Not allowed to follow this topic" });
          return;
        }
        const handle = this.subscribe(
          topic,
          (e) =>
            ws.send(
              safeStringify({
                t: "event",
                topic: e.topic,
                seq: e.seq,
                type: e.type,
                ts: e.ts,
                data: e.data,
              }),
            ),
          { since: Number(msg.since) || 0, peer: ws },
        );
        mine.set(topic, handle);
        ws.sendJson({
          t: "subscribed",
          topic,
          seq: handle.seq,
          replayed: handle.replayed,
          gap: handle.gap,
        });
      } else if (msg.t === "unsub") {
        const h = mine.get(String(msg.topic));
        if (h) {
          h.close();
          mine.delete(String(msg.topic));
          ws.sendJson({ t: "unsubscribed", topic: msg.topic });
        }
      } else ws.sendJson({ t: "error", message: `Unknown message type "${msg.t}"` });
    });
    ws.on("close", () => {
      for (const h of mine.values()) h.close();
      mine.clear();
      this.sockets.delete(ws);
    });
    return mine;
  }

  sweep(now = Date.now()) {
    for (const [name, t] of this.topics) {
      if (now - t.touched > this.idleTopicMs && !this.subs.has(name)) this.topics.delete(name);
    }
  }

  stats() {
    let subscribers = 0;
    for (const s of this.subs.values()) subscribers += s.size;
    return {
      topics: this.topics.size,
      subscribers,
      sockets: this.sockets.size,
      published: this.published,
      droppedSlowConsumers: this.dropped,
    };
  }

  close() {
    clearInterval(this.sweeper);
    for (const ws of this.sockets) ws.close(1001, "server stopping");
    this.sockets.clear();
  }
}
