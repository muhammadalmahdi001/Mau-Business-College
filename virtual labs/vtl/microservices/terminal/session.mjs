// One interactive shell. Owns the child process (via the PTY helper), a scrollback ring buffer so a browser can reconnect
// and see what it missed, and the set of attached peers (the owner's tabs plus any trainer watching).
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { StringDecoder } from "node:string_decoder";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PTY_HELPER = path.join(HERE, "pty", "ptyhelper.py");
const OSC_RE = /\x1b\]777;vtl;([^\x07\x1b]*)\x07/g;
const SIGNALS = new Set(["INT", "TERM", "HUP", "QUIT", "KILL", "STOP", "CONT", "TSTP"]);

export const clamp = (n, lo, hi, d) =>
  Number.isFinite(Number(n)) ? Math.max(lo, Math.min(hi, Math.floor(Number(n)))) : d;

export class Session extends EventEmitter {
  constructor({
    id,
    owner,
    name,
    profile,
    cols,
    rows,
    launch,
    python = "python3",
    scrollbackBytes = 262144,
    inputRate = 65536,
    onProxyRevoke,
    yourPort = 0,
  }) {
    super();
    this.id = id;
    this.owner = owner; // { id, name, role }
    this.name = name;
    this.profile = profile;
    this.cols = clamp(cols, 10, 500, 80);
    this.rows = clamp(rows, 3, 200, 24);
    this.launch = launch;
    this.python = python;
    this.createdAt = Date.now();
    this.lastInputAt = this.createdAt;
    this.lastOutputAt = this.createdAt;
    this.state = "starting"; // starting | running | exited
    this.exit = null;
    this.cwd = null;
    this.lastExit = null;
    this.commands = 0;
    this.fg = null;
    this.assist = false;
    this.peers = new Set(); // { ws, user, mode }
    this.scrollback = [];
    this.scrollbackSize = 0;
    this.scrollbackMax = scrollbackBytes;
    this.totalOut = 0;
    this.totalIn = 0;
    this.droppedInput = 0;
    this.carry = "";
    this.pending = "";
    this.flushTimer = null;
    this.paused = false;
    this.decoder = new StringDecoder("utf8");
    this.inBucket = { tokens: inputRate * 8, cap: inputRate * 8, rate: inputRate, at: Date.now() };
    this.onProxyRevoke = onProxyRevoke;
    this.yourPort = yourPort;
    this.lastPortHint = 0;
    this.child = null;
    this.killReason = null;
  }

  get pid() {
    return this.child?.pid ?? null;
  }
  get alive() {
    return this.state === "running" || this.state === "starting";
  }

  start() {
    const { file, args, env, cwd } = this.launch;
    const helperArgs = [
      PTY_HELPER,
      "--cols",
      String(this.cols),
      "--rows",
      String(this.rows),
      "--",
      file,
      ...args,
    ];
    this.child = spawn(this.python, helperArgs, {
      env,
      cwd,
      stdio: ["pipe", "pipe", "pipe", "pipe"],
      detached: true,
    });
    this.child.on("error", (e) => this.#finish(127, null, `failed to start: ${e.message}`));
    this.state = "running";
    this.child.stdout.on("data", (d) => this.#onOutput(d));
    let errBuf = "";
    this.child.stderr.on("data", (d) => {
      errBuf += d.toString("utf8");
      let i;
      while ((i = errBuf.indexOf("\n")) >= 0) {
        const line = errBuf.slice(0, i);
        errBuf = errBuf.slice(i + 1);
        this.#onHelperLine(line);
      }
    });
    this.child.stdin.on("error", () => {
      /* helper gone */
    });
    this.child.stdio[3].on("error", () => {
      /* helper gone */
    });
    this.child.on("close", (code, signal) => this.#finish(code, signal));
    this.emit("started");
    return this;
  }

  #onHelperLine(line) {
    if (!line.startsWith("@vtl:")) return;
    const msg = line.slice(5);
    if (msg.startsWith("fg ")) {
      const [, pid, ...name] = msg.split(" ");
      this.fg = { pid: Number(pid), name: name.join(" ") };
      this.broadcast({ t: "fg", ...this.fg });
      this.emit("fg", this.fg);
    }
  }

  #onOutput(buf) {
    const text = this.decoder.write(buf);
    if (!text) return;
    this.lastOutputAt = Date.now();
    this.totalOut += buf.length;
    this.#scanMarkers(text);
    this.#scanHints(text);
    this.scrollback.push(text);
    this.scrollbackSize += text.length;
    while (this.scrollbackSize > this.scrollbackMax && this.scrollback.length > 1)
      this.scrollbackSize -= this.scrollback.shift().length;
    this.pending += text;
    if (!this.flushTimer) this.flushTimer = setTimeout(() => this.#flush(), 8);
    if (!this.paused && this.#maxBuffered() > 1 << 20) {
      this.paused = true;
      this.child.stdout.pause();
      const check = setInterval(() => {
        if (!this.alive || this.#maxBuffered() < 256 * 1024) {
          clearInterval(check);
          this.paused = false;
          this.child?.stdout.resume();
        }
      }, 20);
      check.unref();
    }
  }

  // Learners share the machine's ports. When a program fails because its port is taken, say what to do instead of leaving a cryptic error.
  #scanHints(text) {
    if (!/EADDRINUSE|[Aa]ddress already in use|Errno 98|port is already allocated/.test(text))
      return;
    const now = Date.now();
    if (now - this.lastPortHint < 30000) return;
    this.lastPortHint = now;
    const m = /(?:EADDRINUSE[^\n]*?|in use[^\n]*?)[: ](\d{4,5})\b/.exec(text);
    this.broadcast({
      t: "warn",
      msg: `${m ? `Port ${m[1]} is` : "That port is"} already taken (the lab is shared, so another learner's app may be using it). Use your own port: ${this.yourPort ? `PORT=${this.yourPort}` : "echo $PORT"} (for example: PORT=${this.yourPort || "$PORT"} npm start). Your port is in $PORT in every terminal.`,
    });
  }

  #maxBuffered() {
    let m = 0;
    for (const p of this.peers) m = Math.max(m, p.ws.buffered);
    return m;
  }

  #flush() {
    this.flushTimer = null;
    if (!this.pending) return;
    const d = this.pending;
    this.pending = "";
    this.broadcast({ t: "out", d });
  }

  // Prompt markers: ESC ] 777 ; vtl ; exit=0;cwd=/path BEL. Split across chunks is handled with a small carry buffer.
  #scanMarkers(text) {
    const s = this.carry + text;
    let m;
    OSC_RE.lastIndex = 0;
    while ((m = OSC_RE.exec(s))) {
      const kv = Object.fromEntries(
        m[1].split(";").map((p) => {
          const i = p.indexOf("=");
          return i < 0 ? [p, ""] : [p.slice(0, i), p.slice(i + 1)];
        }),
      );
      if (kv.cwd !== undefined) this.cwd = kv.cwd;
      if (kv.exit !== undefined) {
        this.lastExit = Number(kv.exit);
        this.commands++;
        this.emit("prompt", { exit: this.lastExit, cwd: this.cwd });
      }
    }
    const tail = s.lastIndexOf("\x1b]777");
    this.carry = tail >= 0 && s.indexOf("\x07", tail) < 0 ? s.slice(tail, tail + 400) : "";
  }

  #finish(code, signal, note) {
    if (this.state === "exited") return;
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.#flush();
    }
    this.state = "exited";
    this.exit = {
      code: code ?? null,
      signal: signal ?? null,
      at: Date.now(),
      reason: this.killReason,
      note: note || null,
    };
    this.onProxyRevoke?.();
    this.broadcast({ t: "exit", ...this.exit });
    this.emit("exit", this.exit);
  }

  broadcast(msg, { only } = {}) {
    const txt = JSON.stringify(msg);
    for (const p of this.peers) {
      if (only && !only(p)) continue;
      if (!p.ws.closed) p.ws.send(txt);
    }
  }

  attach(ws, user, { mode = "rw", since = 0 } = {}) {
    const peer = { ws, user, mode, joinedAt: Date.now() };
    this.peers.add(peer);
    const replay = this.scrollback.join("");
    ws.sendJson({
      t: "ready",
      id: this.id,
      name: this.name,
      profile: this.profile,
      cols: this.cols,
      rows: this.rows,
      state: this.state,
      exit: this.exit,
      mode,
      cwd: this.cwd,
      replay,
      assist: this.assist,
      owner: { id: this.owner.id, name: this.owner.name },
      since,
    });
    this.#announcePeers();
    return peer;
  }

  detach(peer) {
    this.peers.delete(peer);
    this.#announcePeers();
    this.emit("detach", peer);
  }

  #announcePeers() {
    const list = [...this.peers].map((p) => ({
      user: p.user.id,
      name: p.user.name,
      role: p.user.role,
      mode: p.mode,
    }));
    this.broadcast({ t: "peers", list, assist: this.assist });
  }

  // Close every attached socket (terminal closed by its owner, or the service is stopping). Browsers see a normal close.
  closePeers(code = 1000, reason = "terminal closed") {
    for (const p of [...this.peers]) {
      try {
        p.ws.close(code, reason);
      } catch {
        /* already gone */
      }
    }
  }

  setAssist(on, byUserId) {
    if (byUserId !== this.owner.id) return false;
    this.assist = !!on;
    this.#announcePeers();
    this.emit("assist", this.assist);
    return true;
  }

  canWrite(peer) {
    if (peer.mode === "watch") return false;
    if (peer.user.id === this.owner.id) return true;
    return peer.mode === "assist" && this.assist;
  }

  write(data, peer) {
    if (!this.alive || !this.child?.stdin?.writable) return false;
    if (peer && !this.canWrite(peer)) return false;
    const bytes = Buffer.byteLength(data);
    const b = this.inBucket;
    const now = Date.now();
    b.tokens = Math.min(b.cap, b.tokens + ((now - b.at) / 1000) * b.rate);
    b.at = now;
    if (bytes > b.tokens) {
      this.droppedInput += bytes;
      return false;
    }
    b.tokens -= bytes;
    this.totalIn += bytes;
    this.lastInputAt = now;
    return this.child.stdin.write(data) || true;
  }

  resize(cols, rows) {
    this.cols = clamp(cols, 10, 500, this.cols);
    this.rows = clamp(rows, 3, 200, this.rows);
    this.#ctl(`R ${this.cols} ${this.rows}`);
    this.broadcast({ t: "size", cols: this.cols, rows: this.rows });
  }

  signal(sig) {
    if (!SIGNALS.has(sig)) return false;
    this.#ctl(`S ${sig}`);
    return true;
  }

  #ctl(line) {
    try {
      this.child?.stdio[3]?.write(`${line}\n`);
    } catch {
      /* helper gone */
    }
  }

  kill(reason = "killed") {
    if (!this.alive) return;
    this.killReason = reason;
    this.#ctl("K");
    const t = setTimeout(() => {
      try {
        process.kill(-this.child.pid, "SIGKILL");
      } catch {
        /* gone */
      }
      try {
        this.child.kill("SIGKILL");
      } catch {
        /* gone */
      }
    }, 1200);
    t.unref();
  }

  info({ withPeers = true } = {}) {
    return {
      id: this.id,
      name: this.name,
      profile: this.profile,
      owner: { id: this.owner.id, name: this.owner.name },
      state: this.state,
      exit: this.exit,
      cols: this.cols,
      rows: this.rows,
      cwd: this.cwd,
      lastExit: this.lastExit,
      commands: this.commands,
      createdAt: new Date(this.createdAt).toISOString(),
      lastInputAt: new Date(this.lastInputAt).toISOString(),
      lastOutputAt: new Date(this.lastOutputAt).toISOString(),
      fg: this.fg,
      assist: this.assist,
      bytesOut: this.totalOut,
      bytesIn: this.totalIn,
      droppedInput: this.droppedInput,
      sandbox: this.launch.profile,
      ...(withPeers
        ? {
            peers: [...this.peers].map((p) => ({
              user: p.user.id,
              role: p.user.role,
              mode: p.mode,
            })),
          }
        : {}),
    };
  }

  scrollbackText(lines = 200) {
    const all = this.scrollback.join("");
    // strip ANSI/OSC for a plain-text view (trainer review, copy to report)
    const plain = all
      .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "")
      .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
      .replace(/\r(?!\n)/g, "\n");
    return plain.split("\n").slice(-lines).join("\n");
  }
}
