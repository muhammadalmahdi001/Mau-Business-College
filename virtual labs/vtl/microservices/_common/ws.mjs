// RFC 6455 WebSocket over node:net sockets (server handshake + a small client for tests/tools).
// Differences from core/lib/ws.mjs: binary frames, fragmentation, close codes, heartbeat with dead-peer detection,
// and `buffered` (bytes queued on the socket) so producers such as a PTY can apply backpressure.
import crypto from "node:crypto";
import http from "node:http";
import { EventEmitter } from "node:events";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
export const acceptKey = (k) =>
  crypto
    .createHash("sha1")
    .update(k + GUID)
    .digest("base64");

export function encodeFrame(data, opcode = 1, mask = false) {
  const p = Buffer.isBuffer(data) ? data : Buffer.from(String(data));
  const n = p.length;
  const head = [0x80 | opcode];
  const m = mask ? 0x80 : 0;
  if (n < 126) head.push(m | n);
  else if (n < 65536) head.push(m | 126, n >> 8, n & 255);
  else head.push(m | 127, 0, 0, 0, 0, (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  if (!mask) return Buffer.concat([Buffer.from(head), p]);
  const key = crypto.randomBytes(4);
  const out = Buffer.alloc(n);
  for (let i = 0; i < n; i++) out[i] = p[i] ^ key[i % 4];
  return Buffer.concat([Buffer.from(head), key, out]);
}

export class WsPeer extends EventEmitter {
  constructor(socket, { client = false, maxPayload = 4 << 20, heartbeatMs = 20000 } = {}) {
    super();
    this.socket = socket;
    this.client = client;
    this.maxPayload = maxPayload;
    this.buf = Buffer.alloc(0);
    this.frag = null;
    this.closed = false;
    this.alive = true;
    this.pending = [];
    this.hasListener = false;
    socket.on("data", (d) => this.#onData(d));
    socket.on("close", () => this.#finish());
    socket.on("error", () => this.#finish());
    socket.setNoDelay?.(true);
    if (heartbeatMs) {
      this.hb = setInterval(() => {
        if (!this.alive) {
          this.terminate();
          return;
        }
        this.alive = false;
        this.#raw(encodeFrame("", 9, this.client));
      }, heartbeatMs);
      this.hb.unref();
    }
  }

  // Messages that arrive before a 'message' handler exists are queued and delivered on the first subscription.
  on(ev, fn) {
    super.on(ev, fn);
    if (ev === "message" && !this.hasListener) {
      this.hasListener = true;
      const q = this.pending.splice(0);
      setImmediate(() => q.forEach((m) => this.emit("message", m.data, m.binary)));
    }
    return this;
  }

  get buffered() {
    return this.socket.writableLength || 0;
  }

  #finish() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.hb);
    this.emit("close");
  }

  #onData(d) {
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = !!(b[0] & 0x80);
      const op = b[0] & 15;
      const masked = !!(b[1] & 0x80);
      let len = b[1] & 127;
      let off = 2;
      if (!this.client && !masked) {
        this.close(1002, "client frames must be masked");
        return;
      }
      if (len === 126) {
        if (b.length < 4) return;
        len = b.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (b.length < 10) return;
        if (b.readUInt32BE(2) !== 0) {
          this.close(1009, "frame too big");
          return;
        }
        len = b.readUInt32BE(6);
        off = 10;
      }
      if (len > this.maxPayload) {
        this.close(1009, "message too big");
        return;
      }
      const need = off + (masked ? 4 : 0) + len;
      if (b.length < need) return;
      let payload = b.subarray(off + (masked ? 4 : 0), need);
      if (masked) {
        const key = b.subarray(off, off + 4);
        const out = Buffer.alloc(len);
        for (let i = 0; i < len; i++) out[i] = payload[i] ^ key[i % 4];
        payload = out;
      } else payload = Buffer.from(payload);
      this.buf = b.subarray(need);
      if (op === 8) {
        this.close(1000);
        return;
      }
      if (op === 9) {
        this.#raw(encodeFrame(payload, 10, this.client));
        continue;
      }
      if (op === 10) {
        this.alive = true;
        continue;
      }
      if (op === 1 || op === 2) this.frag = { op, parts: [payload], size: payload.length };
      else if (op === 0 && this.frag) {
        this.frag.parts.push(payload);
        this.frag.size += payload.length;
      } else {
        this.close(1002, "bad frame");
        return;
      }
      if (this.frag.size > this.maxPayload) {
        this.close(1009, "message too big");
        return;
      }
      if (fin) {
        const all = Buffer.concat(this.frag.parts);
        const binary = this.frag.op === 2;
        this.frag = null;
        this.alive = true;
        const msg = { data: binary ? all : all.toString("utf8"), binary };
        if (this.hasListener) this.emit("message", msg.data, binary);
        else this.pending.push(msg);
      }
    }
  }

  #raw(buf) {
    if (!this.closed && !this.socket.destroyed) this.socket.write(buf);
  }
  send(text) {
    this.#raw(encodeFrame(text, 1, this.client));
  }
  sendBinary(buf) {
    this.#raw(encodeFrame(buf, 2, this.client));
  }
  sendJson(o) {
    this.send(JSON.stringify(o));
  }
  ping() {
    this.#raw(encodeFrame("", 9, this.client));
  }
  close(code = 1000, reason = "") {
    if (this.closed) return;
    const p = Buffer.alloc(2 + Buffer.byteLength(reason));
    p.writeUInt16BE(code);
    p.write(reason, 2);
    try {
      this.socket.write(encodeFrame(p, 8, this.client));
    } catch {
      /* socket already gone */
    }
    this.socket.end();
    setTimeout(() => this.socket.destroy(), 250).unref();
    this.#finish();
  }
  terminate() {
    this.socket.destroy();
    this.#finish();
  }
}

// Server side: call from server.on('upgrade'). Returns a WsPeer or null (after writing an HTTP error).
export function acceptUpgrade(req, socket, opts) {
  const k = req.headers["sec-websocket-key"];
  if (
    !k ||
    String(req.headers.upgrade).toLowerCase() !== "websocket" ||
    req.headers["sec-websocket-version"] !== "13"
  ) {
    socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    return null;
  }
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptKey(k)}\r\n\r\n`,
  );
  return new WsPeer(socket, opts);
}

export const refuse = (socket, code, msg) => {
  socket.end(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
};

// Client (tests, CLI tools). Resolves to a connected WsPeer.
export function wsConnect(url, opts = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const key = crypto.randomBytes(16).toString("base64");
    const req = http.request({
      host: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Key": key,
        "Sec-WebSocket-Version": "13",
        ...(opts.headers || {}),
      },
    });
    req.on("upgrade", (res, socket, head) => {
      if (res.headers["sec-websocket-accept"] !== acceptKey(key)) {
        socket.destroy();
        reject(new Error("bad Sec-WebSocket-Accept"));
        return;
      }
      if (head?.length) socket.unshift(head);
      resolve(new WsPeer(socket, { client: true, heartbeatMs: 0, ...opts }));
    });
    req.on("response", (res) => {
      reject(
        Object.assign(new Error(`handshake refused: HTTP ${res.statusCode}`), {
          status: res.statusCode,
        }),
      );
      res.resume();
    });
    req.on("error", reject);
    req.end();
  });
}
