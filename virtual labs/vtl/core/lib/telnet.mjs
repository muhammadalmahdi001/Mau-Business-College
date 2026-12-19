// Telnet CLI client (raw TCP + IAC negotiation refusal): login, enable, prompt-synchronised command execution, --More-- paging, error detection.
import net from "node:net";
import { VErr } from "../util.mjs";
const IAC = 255,
  DONT = 254,
  DO = 253,
  WONT = 252,
  WILL = 251,
  SB = 250,
  SE = 240;
export const PROMPT = /(?:^|\n)([\w.\-/]+)(\((?:config[\w\-]*)\))?([#>])\s?$/;
export const ERR =
  /^% ?(Invalid input|Incomplete command|Ambiguous command|Unknown command|Access denied|Bad)/im;
export class CliSession {
  static connect({ host, port = 23, timeoutMs = 4000 }) {
    return new Promise((ok, no) => {
      const s = net.connect({ host, port });
      const t = setTimeout(() => {
        s.destroy();
        no(new VErr(`connection to ${host}:${port} timed out`));
      }, timeoutMs);
      s.once("connect", () => {
        clearTimeout(t);
        ok(new CliSession(s, timeoutMs));
      });
      s.once("error", (e) => {
        clearTimeout(t);
        no(new VErr(`cannot connect to ${host}:${port}: ${e.code || e.message}`));
      });
    });
  }
  constructor(sock, timeoutMs) {
    this.s = sock;
    this.buf = "";
    this.timeoutMs = timeoutMs;
    this.closed = false;
    this.waiters = [];
    sock.on("data", (d) => this.#on(d));
    sock.on("close", () => {
      this.closed = true;
      this.#poke();
    });
    sock.on("error", () => {});
    this.transcript = [];
  }
  #on(d) {
    const out = [];
    for (let i = 0; i < d.length; i++) {
      if (d[i] === IAC) {
        const c = d[i + 1];
        if (c === DO || c === DONT || c === WILL || c === WONT) {
          const opt = d[i + 2];
          this.s.write(
            Buffer.from([IAC, c === DO ? WONT : c === WILL ? DONT : c === DONT ? WONT : DONT, opt]),
          );
          i += 2;
        } else if (c === SB) {
          while (i < d.length && !(d[i] === IAC && d[i + 1] === SE)) i++;
          i++;
        } else if (c === IAC) {
          out.push(255);
          i++;
        } else i++;
      } else out.push(d[i]);
    }
    this.buf += Buffer.from(out).toString("utf8").replace(/\r/g, "");
    if (/--More--/.test(this.buf)) {
      this.buf = this.buf.replace(/\s*--More--\s*/g, "\n");
      this.s.write(" ");
    }
    this.#poke();
  }
  #poke() {
    for (const w of [...this.waiters]) w();
  }
  // Wait until the buffer matches `re`; returns text up to and including the match and consumes it.
  expect(re, ms = this.timeoutMs) {
    return new Promise((ok, no) => {
      const t0 = Date.now();
      const check = () => {
        const m = re.exec(this.buf);
        if (m) {
          const text = this.buf.slice(0, m.index + m[0].length);
          this.buf = this.buf.slice(m.index + m[0].length);
          clean();
          return ok(text);
        }
        if (this.closed) {
          clean();
          return no(new VErr("device closed the connection"));
        }
      };
      const timer = setTimeout(() => {
          clean();
          no(
            new VErr(
              `timed out after ${ms} ms waiting for ${re}; last output: ${JSON.stringify(this.buf.slice(-80))}`,
            ),
          );
        }, ms),
        clean = () => {
          clearTimeout(timer);
          this.waiters = this.waiters.filter((w) => w !== check);
        };
      this.waiters.push(check);
      check();
    });
  }
  send(line) {
    this.s.write(line + "\r\n");
  }
  async login({ username, password, enable }) {
    const first = await this.expect(/(?:(?:Username|login):\s*$|Password:\s*$|[#>]\s?$)/im);
    if (/(Username|login):\s*$/i.test(first)) {
      this.send(username || "");
      const n = await this.expect(/(Password:\s*$|[#>]\s?$)/im);
      if (/Password:/i.test(n)) {
        this.send(password || "");
        const r = await this.expect(
          /(?:[#>]\s?$|Username:\s*$|Password:\s*$|% ?Authentication failed.*\n)/im,
        );
        if (/Username:|Password:|Authentication failed/i.test(r))
          throw new VErr("login failed: device rejected the credentials", undefined, 401);
      }
    } else if (/Password:/i.test(first)) {
      this.send(password || "");
      const r = await this.expect(/(?:[#>]\s?$|Password:\s*$|% ?Bad passwords.*\n)/im);
      if (/Password:|Bad passwords/i.test(r))
        throw new VErr("login failed: device rejected the password", undefined, 401);
    }
    let prompt = await this.#sync();
    if (prompt.mode === ">") {
      this.send("enable");
      const e = await this.expect(/(?:Password:\s*$|[#>]\s?$)/im);
      if (/Password:/i.test(e)) {
        this.send(enable || password || "");
        const r = await this.expect(/(?:[#>]\s?$|Password:\s*$|% ?Access denied.*\n)/im);
        if (/Password:|Access denied/i.test(r))
          throw new VErr("enable password rejected", undefined, 401);
      }
      prompt = await this.#sync();
    }
    return prompt;
  }
  async #sync() {
    this.send("");
    const t = await this.expect(PROMPT);
    const m = PROMPT.exec(t);
    return { host: m[1], config: !!m[2], mode: m[3] };
  }
  // Run one command; resolves {output, error, prompt}. Does not throw on a device-reported error: callers decide.
  async run(cmd, ms) {
    this.send(cmd);
    const raw = await this.expect(PROMPT, ms),
      m = PROMPT.exec(raw);
    let out = raw.slice(0, m.index);
    const lines = out.split("\n");
    if (lines[0].trim() === cmd.trim()) lines.shift();
    out = lines.join("\n").trim();
    const error = ERR.exec(out)?.[0] || null;
    this.transcript.push({ cmd, out: out.slice(0, 600), error });
    return { output: out, error, prompt: { host: m[1], config: !!m[2], mode: m[3] } };
  }
  close() {
    try {
      this.s.end();
      setTimeout(() => this.s.destroy(), 100).unref();
    } catch {
      /* already closed */
    }
  }
}
