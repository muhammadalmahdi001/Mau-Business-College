// Minimal RFC 6455 WebSocket (text frames, ping/pong, close, fragmentation) over node:net sockets. Server handshake + a small client used by tests/tools.
import crypto from "node:crypto";
import http from "node:http";
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11",
  MAX_PAYLOAD = 1 << 20;
export const acceptKey = (k) =>
  crypto
    .createHash("sha1")
    .update(k + GUID)
    .digest("base64");
export function encodeFrame(data, opcode = 1, mask = false) {
  const p = Buffer.isBuffer(data) ? data : Buffer.from(String(data)),
    n = p.length;
  const head = [0x80 | opcode];
  const mbit = mask ? 0x80 : 0;
  if (n < 126) head.push(mbit | n);
  else if (n < 65536) head.push(mbit | 126, n >> 8, n & 255);
  else {
    head.push(mbit | 127, 0, 0, 0, 0, (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  }
  if (!mask) return Buffer.concat([Buffer.from(head), p]);
  const m = crypto.randomBytes(4),
    out = Buffer.alloc(n);
  for (let i = 0; i < n; i++) out[i] = p[i] ^ m[i % 4];
  return Buffer.concat([Buffer.from(head), m, out]);
}
export class WsConn {
  constructor(socket, { client = false } = {}) {
    this.socket = socket;
    this.client = client;
    this.buf = Buffer.alloc(0);
    this.frag = null;
    this.closed = false;
    this._om = null;
    this._q = [];
    this.onclose = () => {};
    socket.on("data", (d) => this.#data(d));
    socket.on("close", () => this.#end());
    socket.on("error", () => this.#end());
    socket.setNoDelay?.(true);
  }
  // Messages that arrive before a handler is attached are queued, then delivered when onmessage is first set (no lost 'hello').
  get onmessage() {
    return this._om || (() => {});
  }
  set onmessage(fn) {
    const first = !this._om;
    this._om = fn;
    if (first && this._q.length) {
      const q = this._q.splice(0);
      setImmediate(() => q.forEach((m) => this._om(m)));
    }
  }
  #deliver(m) {
    if (this._om) {
      try {
        this._om(m);
      } catch {
        /* handler errors must not kill the socket loop */
      }
    } else this._q.push(m);
  }
  #end() {
    if (!this.closed) {
      this.closed = true;
      this.onclose();
    }
  }
  #data(d) {
    this.buf = Buffer.concat([this.buf, d]);
    for (;;) {
      const b = this.buf;
      if (b.length < 2) return;
      const fin = !!(b[0] & 0x80),
        op = b[0] & 15,
        masked = !!(b[1] & 0x80);
      let len = b[1] & 127,
        off = 2;
      if (!this.client && !masked) return this.close(1002, "client frames must be masked");
      if (len === 126) {
        if (b.length < 4) return;
        len = b.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (b.length < 10) return;
        if (b.readUInt32BE(2) !== 0) return this.close(1009, "too big");
        len = b.readUInt32BE(6);
        off = 10;
      }
      if (len > MAX_PAYLOAD) return this.close(1009, "message too big");
      const need = off + (masked ? 4 : 0) + len;
      if (b.length < need) return;
      let payload = b.subarray(off + (masked ? 4 : 0), need);
      if (masked) {
        const m = b.subarray(off, off + 4),
          o = Buffer.alloc(len);
        for (let i = 0; i < len; i++) o[i] = payload[i] ^ m[i % 4];
        payload = o;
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
      if (op === 10) continue;
      if (op === 1 || op === 2) {
        this.frag = { op, parts: [payload] };
      } else if (op === 0 && this.frag) this.frag.parts.push(payload);
      else return this.close(1002, "bad frame");
      if (fin) {
        const all = Buffer.concat(this.frag.parts);
        this.frag = null;
        if (all.length > MAX_PAYLOAD) return this.close(1009, "too big");
        this.#deliver(all.toString("utf8"));
      }
    }
  }
  #raw(buf) {
    if (!this.closed && !this.socket.destroyed) this.socket.write(buf);
  }
  send(text) {
    this.#raw(encodeFrame(text, 1, this.client));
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
    setTimeout(() => this.socket.destroy(), 200).unref();
    this.#end();
  }
}
// Server side: call from server.on('upgrade'). Returns a WsConn or null (after writing an HTTP error).
export function acceptUpgrade(req, socket) {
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
  return new WsConn(socket);
}
export const refuse = (socket, code, msg) => {
  socket.end(`HTTP/1.1 ${code} ${msg}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
};
// Client side (used by tests and the CLI agent): resolves to a connected WsConn.
export function wsConnect(url) {
  return new Promise((ok, no) => {
    const u = new URL(url),
      key = crypto.randomBytes(16).toString("base64");
    const req = http.request({
      host: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      headers: {
        Connection: "Upgrade",
        Upgrade: "websocket",
        "Sec-WebSocket-Key": key,
        "Sec-WebSocket-Version": "13",
      },
    });
    req.on("upgrade", (res, socket, head) => {
      if (res.headers["sec-websocket-accept"] !== acceptKey(key)) {
        socket.destroy();
        return no(new Error("bad Sec-WebSocket-Accept"));
      }
      const c = new WsConn(socket, { client: true });
      if (head?.length) socket.unshift(head);
      ok(c);
    });
    req.on("response", (res) => {
      no(new Error(`handshake refused: HTTP ${res.statusCode}`));
      res.resume();
    });
    req.on("error", no);
    req.end();
  });
}
