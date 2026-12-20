import net from "node:net";
import tls from "node:tls";
import { randomBytes } from "node:crypto";

/**
 * Direct delivery, for installations that have no separate notification service: email over SMTP and SMS through Africa's Talking.
 * Both are small, dependency-free and covered by tests against local stand-in servers. A message that cannot be delivered throws, so the
 * outbox keeps it and retries (it is never silently dropped).
 */
export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user?: string;
  pass?: string;
  from: string;
  timeoutMs?: number;
  rejectUnauthorized?: boolean;
}
export interface SmsConfig {
  provider: "africastalking";
  username: string;
  apiKey: string;
  senderId?: string;
  baseUrl: string;
  defaultCountryCode: string;
}
export interface Providers {
  smtp?: SmtpConfig;
  sms?: SmsConfig;
}

const noCrlf = (s: string, what: string) => {
  if (/[\r\n]/.test(s)) throw new Error(`${what} must not contain line breaks`);
  return s;
};
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64");
const encodeHeader = (s: string) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const wrap76 = (s: string) => s.replace(/(.{76})/g, "$1\r\n");
const addr = (s: string) => {
  const m = /<([^>]+)>/.exec(s);
  return (m ? m[1] : s).trim();
};

class SmtpConn {
  private buf = "";
  private waiting: ((r: { code: number; text: string }) => void) | null = null;
  private lines: string[] = [];
  private err: Error | null = null;
  private failer: ((e: Error) => void) | null = null;
  constructor(public sock: net.Socket) {
    this.attach(sock);
  }
  /** Note: no setEncoding here: after STARTTLS the same socket carries binary TLS records. */
  private attach(s: net.Socket) {
    s.on("data", (d: Buffer | string) => {
      this.buf += d.toString();
      this.pump();
    });
    s.on("error", (e) => {
      this.err = e;
      this.failer?.(e);
    });
    s.on("close", () => {
      if (!this.err) {
        this.err = new Error("connection closed by the mail server");
        this.failer?.(this.err);
      }
    });
  }
  private pump() {
    let i;
    while ((i = this.buf.indexOf("\r\n")) >= 0) {
      const line = this.buf.slice(0, i);
      this.buf = this.buf.slice(i + 2);
      this.lines.push(line);
      if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
        const code = Number(line.slice(0, 3));
        const text = this.lines.join("\n");
        this.lines = [];
        const w = this.waiting;
        this.waiting = null;
        w?.({ code, text });
      }
    }
  }
  reply(timeoutMs: number): Promise<{ code: number; text: string }> {
    return new Promise((resolve, reject) => {
      if (this.err) return reject(this.err);
      const t = setTimeout(() => {
        this.waiting = null;
        reject(new Error("the mail server did not answer in time"));
      }, timeoutMs);
      this.failer = (e) => {
        clearTimeout(t);
        reject(e);
      };
      this.waiting = (r) => {
        clearTimeout(t);
        resolve(r);
      };
      this.pump();
    });
  }
  write(s: string) {
    this.sock.write(s + "\r\n");
  }
  async upgrade(host: string, reject: boolean): Promise<void> {
    const raw = this.sock;
    raw.removeAllListeners("data");
    raw.removeAllListeners("close");
    raw.removeAllListeners("error");
    this.buf = "";
    this.lines = [];
    const s = tls.connect({ socket: raw, servername: host, rejectUnauthorized: reject });
    await new Promise<void>((res, rej) => {
      s.once("secureConnect", () => res());
      s.once("error", rej);
    });
    this.sock = s;
    this.err = null;
    this.attach(s);
  }
}

/** Opens a connection, optionally secures it, signs in. Returns the live connection after a successful EHLO/AUTH. */
async function smtpOpen(c: SmtpConfig): Promise<SmtpConn> {
  const timeout = c.timeoutMs ?? 20_000;
  const reject = c.rejectUnauthorized ?? true;
  const sock: net.Socket = await new Promise((res, rej) => {
    const s = c.secure
      ? tls.connect(
          { host: c.host, port: c.port, servername: c.host, rejectUnauthorized: reject },
          () => res(s),
        )
      : net.connect({ host: c.host, port: c.port }, () => res(s));
    s.once("error", rej);
    s.setTimeout(timeout, () => s.destroy(new Error("connection to the mail server timed out")));
  });
  const conn = new SmtpConn(sock);
  const expect = async (ok: number[], what: string) => {
    const r = await conn.reply(timeout);
    if (!ok.includes(r.code)) throw new Error(`${what}: ${r.text.split("\n").pop()}`);
    return r;
  };
  try {
    await expect([220], "greeting");
    conn.write("EHLO poe.local");
    let r = await expect([250], "EHLO");
    let secured = c.secure;
    if (!secured && /STARTTLS/i.test(r.text)) {
      conn.write("STARTTLS");
      await expect([220], "STARTTLS");
      await conn.upgrade(c.host, reject);
      secured = true;
      conn.write("EHLO poe.local");
      r = await expect([250], "EHLO after STARTTLS");
    }
    if (c.user) {
      const local = ["127.0.0.1", "localhost", "::1"].includes(c.host);
      if (!secured && !local)
        throw new Error(
          "the mail server does not offer encryption (STARTTLS); refusing to send the password in clear",
        );
      conn.write(`AUTH PLAIN ${b64(`\0${c.user}\0${c.pass ?? ""}`)}`);
      const a = await conn.reply(timeout);
      if (a.code !== 235)
        throw new Error(`sign-in to the mail server was refused: ${a.text.split("\n").pop()}`);
    }
    return conn;
  } catch (e) {
    conn.sock.destroy();
    throw e;
  }
}

export async function smtpVerify(c: SmtpConfig): Promise<{ ok: true }> {
  const conn = await smtpOpen(c);
  try {
    conn.write("QUIT");
  } catch {
    /* closing */
  }
  conn.sock.end();
  return { ok: true };
}

export async function smtpSend(
  c: SmtpConfig,
  m: { to: string; subject: string; body: string; id?: string },
): Promise<{ ref: string }> {
  noCrlf(m.to, "recipient");
  noCrlf(m.subject, "subject");
  noCrlf(c.from, "sender");
  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(m.to))
    throw new Error("the recipient is not a valid email address");
  const timeout = c.timeoutMs ?? 20_000;
  const conn = await smtpOpen(c);
  const id = `<${m.id ?? randomBytes(10).toString("hex")}@${c.from.split("@").pop()!.replace(/[>\s]/g, "")}>`;
  const expect = async (ok: number[], what: string) => {
    const r = await conn.reply(timeout);
    if (!ok.includes(r.code)) throw new Error(`${what}: ${r.text.split("\n").pop()}`);
    return r;
  };
  try {
    conn.write(`MAIL FROM:<${addr(c.from)}>`);
    await expect([250], "sender refused");
    conn.write(`RCPT TO:<${m.to}>`);
    await expect([250, 251], "recipient refused");
    conn.write("DATA");
    await expect([354], "DATA");
    const headers = [
      `From: ${c.from}`,
      `To: ${m.to}`,
      `Subject: ${encodeHeader(m.subject)}`,
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: ${id}`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=utf-8",
      "Content-Transfer-Encoding: base64",
    ].join("\r\n");
    conn.write(`${headers}\r\n\r\n${wrap76(b64(m.body))}\r\n.`);
    await expect([250], "message refused");
    conn.write("QUIT");
    conn.sock.end();
    return { ref: `smtp:${id}` };
  } catch (e) {
    conn.sock.destroy();
    throw e;
  }
}

/** +254712345678, 0712345678 and 254712345678 all become +254712345678. */
export function normalisePhone(raw: string, cc: string): string {
  const d = raw.replace(/[\s()-]/g, "");
  if (/^\+\d{9,15}$/.test(d)) return d;
  if (/^00\d{9,15}$/.test(d)) return `+${d.slice(2)}`;
  if (new RegExp(`^${cc}\\d{8,10}$`).test(d)) return `+${d}`;
  if (/^0\d{8,10}$/.test(d)) return `+${cc}${d.slice(1)}`;
  throw new Error("the recipient is not a valid phone number");
}

export async function smsSend(
  c: SmsConfig,
  m: { to: string; body: string },
): Promise<{ ref: string }> {
  const to = normalisePhone(m.to, c.defaultCountryCode);
  const form = new URLSearchParams({ username: c.username, to, message: m.body.slice(0, 1000) });
  if (c.senderId) form.set("from", c.senderId);
  const res = await fetch(`${c.baseUrl}/version1/messaging`, {
    method: "POST",
    headers: {
      apiKey: c.apiKey,
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  let j: any;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error(`SMS provider answered HTTP ${res.status} with something unreadable`);
  }
  if (!res.ok)
    throw new Error(
      `SMS provider refused the request (HTTP ${res.status}): ${String(j?.message ?? text).slice(0, 160)}`,
    );
  const rec = j?.SMSMessageData?.Recipients?.[0];
  if (!rec)
    throw new Error(
      `SMS provider accepted nothing: ${String(j?.SMSMessageData?.Message ?? "no recipient result").slice(0, 160)}`,
    );
  if (![100, 101, 102].includes(Number(rec.statusCode)))
    throw new Error(`SMS was not sent: ${String(rec.status ?? rec.statusCode)}`);
  return { ref: `sms:${rec.messageId ?? "sent"}` };
}

/** Checks the SMS credentials without sending anything (reads the account balance). */
export async function smsVerify(c: SmsConfig): Promise<{ ok: true; balance?: string }> {
  const res = await fetch(`${c.baseUrl}/version1/user?username=${encodeURIComponent(c.username)}`, {
    headers: { apiKey: c.apiKey, Accept: "application/json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (res.status === 401 || res.status === 403)
    throw new Error("the SMS provider refused the username or API key");
  if (!res.ok) throw new Error(`the SMS provider answered HTTP ${res.status}`);
  const j: any = await res.json().catch(() => ({}));
  return { ok: true, balance: j?.UserData?.balance };
}

export function providersFromEnv(
  env: Record<string, string | undefined>,
  prod: boolean,
): { providers: Providers; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];
  const providers: Providers = {};
  const t = (n: string) => env[n]?.trim() || undefined;
  const bool = (n: string) => /^(1|true|yes)$/i.test(t(n) ?? "");
  if (t("POE_SMTP_HOST")) {
    const port = Number(t("POE_SMTP_PORT") ?? (bool("POE_SMTP_SECURE") ? 465 : 587));
    const from = t("POE_SMTP_FROM");
    if (!Number.isInteger(port) || port < 1 || port > 65535)
      errors.push("POE_SMTP_PORT must be a port number");
    if (!from)
      errors.push(
        'POE_SMTP_FROM is required when POE_SMTP_HOST is set (for example "MAU Business College <no-reply@college.ac.ke>")',
      );
    else if (!/^[^\r\n]*[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}>?$/.test(from))
      errors.push("POE_SMTP_FROM must contain an email address");
    if (t("POE_SMTP_USER") && !t("POE_SMTP_PASSWORD"))
      errors.push("POE_SMTP_PASSWORD is required when POE_SMTP_USER is set");
    if (prod && bool("POE_SMTP_ALLOW_SELF_SIGNED"))
      errors.push("POE_SMTP_ALLOW_SELF_SIGNED is not allowed in production");
    if (!errors.length)
      providers.smtp = {
        host: t("POE_SMTP_HOST")!,
        port,
        secure: bool("POE_SMTP_SECURE"),
        user: t("POE_SMTP_USER"),
        pass: t("POE_SMTP_PASSWORD"),
        from: from!,
        rejectUnauthorized: !bool("POE_SMTP_ALLOW_SELF_SIGNED"),
      };
  }
  const sp = (t("POE_SMS_PROVIDER") ?? (t("POE_AT_API_KEY") ? "africastalking" : "")).toLowerCase();
  if (sp) {
    if (sp !== "africastalking") errors.push('POE_SMS_PROVIDER must be "africastalking"');
    else {
      if (!t("POE_AT_USERNAME"))
        errors.push('POE_AT_USERNAME is required for SMS (use "sandbox" while testing)');
      if (!t("POE_AT_API_KEY")) errors.push("POE_AT_API_KEY is required for SMS");
      const sandbox = bool("POE_AT_SANDBOX") || t("POE_AT_USERNAME") === "sandbox";
      if (prod && sandbox)
        errors.push(
          "the Africa's Talking sandbox sends no real messages; use a live username and key in production",
        );
      const cc = t("POE_SMS_DEFAULT_COUNTRY_CODE") ?? "254";
      if (!/^\d{1,3}$/.test(cc))
        errors.push("POE_SMS_DEFAULT_COUNTRY_CODE must be digits only, e.g. 254");
      const base =
        t("POE_AT_BASE_URL") ??
        (sandbox ? "https://api.sandbox.africastalking.com" : "https://api.africastalking.com");
      if (prod && !base.startsWith("https://"))
        errors.push("POE_AT_BASE_URL must use https in production");
      if (!errors.some((e) => /AT_|SMS_/.test(e)))
        providers.sms = {
          provider: "africastalking",
          username: t("POE_AT_USERNAME")!,
          apiKey: t("POE_AT_API_KEY")!,
          senderId: t("POE_AT_SENDER_ID"),
          baseUrl: base,
          defaultCountryCode: cc,
        };
    }
  }
  if (prod && !providers.smtp)
    warnings.push(
      "No email provider is set (POE_SMTP_HOST...). Unless the notification integration is configured, email is only written to notifications.log and nobody receives it",
    );
  if (prod && !providers.sms)
    warnings.push(
      "No SMS provider is set (POE_AT_USERNAME, POE_AT_API_KEY). Unless the notification integration is configured, SMS is only written to notifications.log",
    );
  return { providers, errors, warnings };
}
