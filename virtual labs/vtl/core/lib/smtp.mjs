// SMTP client (RFC 5321) + MIME builder (RFC 5322/2045/2047) on node:net / node:tls. No dependencies.
import net from "node:net";
import tls from "node:tls";
import os from "node:os";
import crypto from "node:crypto";
import { VErr } from "../util.mjs";
export class SmtpError extends VErr {
  constructor(m, code, permanent) {
    super(m, { code }, 502);
    this.smtpCode = code;
    this.permanent = permanent;
  }
}
export const EMAIL_RE =
  /^[A-Za-z0-9._%+'-]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
export const E164_RE = /^\+[1-9]\d{7,14}$/;
const noCtl = (s, what) => {
  if (/[\r\n\0]/.test(String(s)))
    throw new VErr(`${what} contains a line break (header injection refused)`);
  return String(s);
};
const word = (s) =>
  /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`;
const wrap76 = (b64) => b64.replace(/(.{76})/g, "$1\r\n");
export function buildMime({ from, to, subject, text, html, messageId, date, headers = {} }) {
  noCtl(from, "from");
  noCtl(subject, "subject");
  const rcpt = (Array.isArray(to) ? to : [to]).map((t) => noCtl(t, "recipient"));
  for (const a of [from, ...rcpt])
    if (!EMAIL_RE.test(a)) throw new VErr(`invalid email address: ${a}`);
  const id = messageId || `<${crypto.randomBytes(12).toString("hex")}@${from.split("@")[1]}>`,
    h = [
      `From: ${from}`,
      `To: ${rcpt.join(", ")}`,
      `Subject: ${word(subject)}`,
      `Date: ${(date || new Date()).toUTCString().replace("GMT", "+0000")}`,
      `Message-ID: ${id}`,
      "MIME-Version: 1.0",
    ];
  for (const [k, v] of Object.entries(headers)) {
    if (!/^[A-Za-z][\w-]*$/.test(k)) throw new VErr("bad header name");
    h.push(`${k}: ${noCtl(v, k)}`);
  }
  const part = (type, body) => {
    const ascii = /^[\x00-\x7f]*$/.test(body) && body.split(/\r?\n/).every((l) => l.length <= 900);
    return ascii
      ? [
          `Content-Type: ${type}; charset=utf-8`,
          "Content-Transfer-Encoding: 7bit",
          "",
          body.replace(/\r?\n/g, "\r\n"),
        ].join("\r\n")
      : [
          `Content-Type: ${type}; charset=utf-8`,
          "Content-Transfer-Encoding: base64",
          "",
          wrap76(Buffer.from(body, "utf8").toString("base64")),
        ].join("\r\n");
  };
  let body;
  if (html) {
    const b = `=_vtl_${crypto.randomBytes(8).toString("hex")}`;
    body = [
      `Content-Type: multipart/alternative; boundary="${b}"`,
      "",
      `--${b}`,
      part("text/plain", text),
      `--${b}`,
      part("text/html", html),
      `--${b}--`,
      "",
    ].join("\r\n");
  } else body = part("text/plain", text);
  return {
    id,
    raw: `${h.join("\r\n")}\r\n${body}`.replace(/\r?\n$/, "") + "\r\n",
    recipients: rcpt,
  };
}
const dotStuff = (raw) => raw.replace(/\r?\n/g, "\r\n").replace(/(^|\r\n)\./g, "$1..");
class Conn {
  constructor(sock, timeoutMs) {
    this.s = sock;
    this.buf = "";
    this.timeout = timeoutMs;
    this.waiter = null;
    this.err = null;
    this.#hook(sock);
  }
  #hook(sock) {
    sock.on("data", (d) => {
      this.buf += d.toString("utf8");
      this.#poke();
    });
    sock.on("error", (e) => {
      this.err = e;
      this.#poke();
    });
    sock.on("close", () => {
      this.closed = true;
      this.#poke();
    });
  }
  rehook(sock) {
    this.s = sock;
    this.buf = "";
    this.#hook(sock);
  }
  #poke() {
    this.waiter?.();
  }
  read() {
    return new Promise((ok, no) => {
      const t = setTimeout(() => {
          this.waiter = null;
          no(new SmtpError("SMTP server timed out", 0, false));
        }, this.timeout),
        check = () => {
          if (this.err) {
            clearTimeout(t);
            this.waiter = null;
            return no(
              new SmtpError(
                `SMTP connection error: ${this.err.code || this.err.message}`,
                0,
                false,
              ),
            );
          }
          const lines = this.buf.split("\r\n");
          const done = lines.findIndex((l) => /^\d{3} /.test(l));
          if (done >= 0) {
            clearTimeout(t);
            this.waiter = null;
            const take = lines.slice(0, done + 1);
            this.buf = lines.slice(done + 1).join("\r\n");
            return ok({
              code: +take[done].slice(0, 3),
              lines: take.map((l) => l.slice(4)),
              text: take.map((l) => l.slice(4)).join("\n"),
            });
          }
          if (this.closed) {
            clearTimeout(t);
            this.waiter = null;
            no(new SmtpError("SMTP server closed the connection", 0, false));
          }
        };
      this.waiter = check;
      check();
    });
  }
  async cmd(line, ok) {
    if (line !== null) this.s.write(line + "\r\n");
    const r = await this.read();
    if (!ok.includes(r.code))
      throw new SmtpError(`SMTP ${r.code}: ${r.text}`, r.code, r.code >= 500);
    return r;
  }
}
export async function sendMail(o) {
  const {
    host,
    port = 587,
    secure = false,
    starttls = "auto",
    user,
    pass,
    from,
    to,
    subject,
    text,
    html,
    timeoutMs = 10000,
    allowPlainAuth = false,
    rejectUnauthorized = true,
    helo = os.hostname() || "localhost",
    headers,
  } = o;
  const mime = buildMime({ from, to, subject, text, html, headers });
  let sock = await new Promise((ok, no) => {
    const s = secure
      ? tls.connect({ host, port, servername: host, rejectUnauthorized }, () => ok(s))
      : net.connect({ host, port }, () => ok(s));
    s.once("error", (e) =>
      no(new SmtpError(`cannot connect to ${host}:${port}: ${e.code || e.message}`, 0, false)),
    );
    s.setTimeout(timeoutMs, () => s.destroy(new Error("socket timeout")));
  });
  const c = new Conn(sock, timeoutMs);
  let encrypted = !!secure;
  try {
    await c.cmd(null, [220]);
    let ehlo = await c.cmd(`EHLO ${helo}`, [250]),
      caps = ehlo.lines.map((l) => l.toUpperCase());
    if (!encrypted && starttls !== "off") {
      if (caps.includes("STARTTLS")) {
        await c.cmd("STARTTLS", [220]);
        sock = await new Promise((ok, no) => {
          const t = tls.connect({ socket: c.s, servername: host, rejectUnauthorized }, () => ok(t));
          t.once("error", (e) => no(new SmtpError(`TLS upgrade failed: ${e.message}`, 0, false)));
        });
        c.rehook(sock);
        encrypted = true;
        ehlo = await c.cmd(`EHLO ${helo}`, [250]);
        caps = ehlo.lines.map((l) => l.toUpperCase());
      } else if (starttls === "required")
        throw new SmtpError("server does not offer STARTTLS but it is required", 0, true);
    }
    if (user) {
      if (!encrypted && !allowPlainAuth)
        throw new SmtpError(
          "refusing to send credentials over an unencrypted connection (enable STARTTLS/TLS)",
          0,
          true,
        );
      const auth = caps.find((l) => l.startsWith("AUTH")) || "";
      if (auth.includes("PLAIN"))
        await c.cmd(`AUTH PLAIN ${Buffer.from(`\0${user}\0${pass}`).toString("base64")}`, [235]);
      else if (auth.includes("LOGIN")) {
        await c.cmd("AUTH LOGIN", [334]);
        await c.cmd(Buffer.from(user).toString("base64"), [334]);
        await c.cmd(Buffer.from(pass).toString("base64"), [235]);
      } else
        throw new SmtpError("server offers no supported AUTH mechanism (PLAIN, LOGIN)", 0, true);
    }
    await c.cmd(`MAIL FROM:<${from}>`, [250]);
    const refused = [],
      accepted = [];
    for (const r of mime.recipients) {
      try {
        await c.cmd(`RCPT TO:<${r}>`, [250, 251]);
        accepted.push(r);
      } catch (e) {
        if (!(e instanceof SmtpError) || !e.smtpCode) throw e;
        refused.push({ recipient: r, code: e.smtpCode, reason: e.message });
      }
    }
    if (!accepted.length)
      throw new SmtpError(
        `all recipients refused: ${refused[0].reason}`,
        refused[0].code,
        refused[0].code >= 500,
      );
    await c.cmd("DATA", [354]);
    const fin = await c.cmd(`${dotStuff(mime.raw)}\r\n.`, [250]);
    try {
      await c.cmd("QUIT", [221]);
    } catch {
      /* server may just hang up */
    }
    return { messageId: mime.id, accepted, refused, serverReply: fin.text, encrypted };
  } finally {
    try {
      c.s.destroy();
    } catch {
      /* closed */
    }
  }
}
