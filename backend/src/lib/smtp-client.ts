// A4 (IAM026/COM) — dependency-free SMTP submission client. notify.ts used to log "would send" and
// report success without sending anything, so password-reset links never left the server.
// Supports implicit TLS (port 465 / SMTP_SECURE=true), STARTTLS (587) and plain relays (local/dev),
// AUTH PLAIN or LOGIN, and UTF-8 subjects/bodies.
import net from "node:net";
import tls from "node:tls";

export type SmtpConfig = {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  secure?: boolean;
  timeoutMs?: number;
  rejectUnauthorized?: boolean;
};
export type MailInput = {
  from: string;
  to: string;
  subject: string;
  text: string;
  date?: Date;
  messageId?: string;
};

const clean = (v: string) => v.replace(/[\r\n]+/g, " ").trim(); // header-injection guard
const addrOnly = (v: string) => (/<([^<>]+)>/.exec(v)?.[1] ?? v).trim();

export function encodeHeader(v: string): string {
  const s = clean(v);
  return /^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, "utf8").toString("base64")}?=`;
}

export function buildMessage(m: MailInput): string {
  const domain = addrOnly(m.from).split("@")[1] ?? "localhost";
  const id =
    m.messageId ?? `${Date.now().toString(36)}.${Math.random().toString(36).slice(2)}@${domain}`;
  const body = Buffer.from(m.text.replace(/\r?\n/g, "\r\n"), "utf8")
    .toString("base64")
    .replace(/(.{76})/g, "$1\r\n");
  return [
    `From: ${clean(m.from)}`,
    `To: ${clean(m.to)}`,
    `Subject: ${encodeHeader(m.subject)}`,
    `Date: ${(m.date ?? new Date()).toUTCString()}`,
    `Message-ID: <${id}>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
    "",
    body,
  ].join("\r\n");
}

/** Dot-stuffs the DATA payload (RFC 5321 §4.5.2). */
export function dotStuff(data: string): string {
  return data.replace(/^\./gm, "..");
}

class Conn {
  private buf = "";
  private waiters: Array<(r: { code: number; lines: string[] }) => void> = [];
  private queue: Array<{ code: number; lines: string[] }> = [];
  private pending: string[] = [];
  private err: Error | null = null;
  private failWaiters: Array<(e: Error) => void> = [];
  constructor(public sock: net.Socket) {
    this.attach(sock);
  }
  attach(sock: net.Socket) {
    this.sock = sock;
    sock.setEncoding("utf8");
    sock.on("data", (d: string) => this.onData(d));
    sock.on("error", (e) => this.fail(e));
    sock.on("close", () => this.fail(new Error("SMTP connection closed")));
  }
  private fail(e: Error) {
    this.err = this.err ?? e;
    this.failWaiters.splice(0).forEach((w) => w(e));
  }
  private onData(d: string) {
    this.buf += d;
    let i: number;
    while ((i = this.buf.indexOf("\n")) >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, "");
      this.buf = this.buf.slice(i + 1);
      this.pending.push(line);
      if (/^\d{3}( |$)/.test(line)) {
        const reply = { code: Number(line.slice(0, 3)), lines: this.pending };
        this.pending = [];
        const w = this.waiters.shift();
        if (w) w(reply);
        else this.queue.push(reply);
      }
    }
  }
  read(): Promise<{ code: number; lines: string[] }> {
    const q = this.queue.shift();
    if (q) return Promise.resolve(q);
    if (this.err) return Promise.reject(this.err);
    return new Promise((resolve, reject) => {
      this.waiters.push(resolve);
      this.failWaiters.push(reject);
    });
  }
  write(s: string) {
    this.sock.write(s);
  }
  async cmd(line: string, ok: number[]) {
    this.write(line + "\r\n");
    const r = await this.read();
    if (!ok.includes(r.code))
      throw new Error(
        `SMTP ${r.code} after "${line.split(" ")[0]}": ${r.lines.join(" ").slice(0, 200)}`,
      );
    return r;
  }
}

function connect(cfg: SmtpConfig): Promise<net.Socket> {
  return new Promise((resolve, reject) => {
    const opts = {
      host: cfg.host,
      port: cfg.port,
      servername: cfg.host,
      rejectUnauthorized: cfg.rejectUnauthorized !== false,
    };
    const s = cfg.secure ? tls.connect(opts) : net.connect({ host: cfg.host, port: cfg.port });
    s.once(cfg.secure ? "secureConnect" : "connect", () => resolve(s));
    s.once("error", reject);
  });
}

export async function sendSmtp(cfg: SmtpConfig, mail: MailInput): Promise<void> {
  const work = async () => {
    const conn = new Conn(await connect(cfg));
    try {
      const greet = await conn.read();
      if (greet.code !== 220) throw new Error(`SMTP greeting ${greet.code}`);
      const name = "measur-lms";
      let ehlo = await conn.cmd(`EHLO ${name}`, [250]);
      if (!cfg.secure && ehlo.lines.some((l) => /STARTTLS/i.test(l))) {
        await conn.cmd("STARTTLS", [220]);
        const upgraded = tls.connect({
          socket: conn.sock,
          servername: cfg.host,
          rejectUnauthorized: cfg.rejectUnauthorized !== false,
        });
        await new Promise<void>((res, rej) => {
          upgraded.once("secureConnect", () => res());
          upgraded.once("error", rej);
        });
        conn.attach(upgraded as unknown as net.Socket);
        ehlo = await conn.cmd(`EHLO ${name}`, [250]);
      }
      if (cfg.user && cfg.pass) {
        const mechs = ehlo.lines.join(" ").toUpperCase();
        if (/AUTH[ =].*PLAIN/.test(mechs) || !/AUTH/.test(mechs)) {
          await conn.cmd(
            `AUTH PLAIN ${Buffer.from(`\0${cfg.user}\0${cfg.pass}`).toString("base64")}`,
            [235],
          );
        } else {
          await conn.cmd("AUTH LOGIN", [334]);
          await conn.cmd(Buffer.from(cfg.user).toString("base64"), [334]);
          await conn.cmd(Buffer.from(cfg.pass).toString("base64"), [235]);
        }
      }
      await conn.cmd(`MAIL FROM:<${addrOnly(clean(mail.from))}>`, [250]);
      await conn.cmd(`RCPT TO:<${addrOnly(clean(mail.to))}>`, [250, 251]);
      await conn.cmd("DATA", [354]);
      conn.write(dotStuff(buildMessage(mail)) + "\r\n.\r\n");
      const done = await conn.read();
      if (done.code !== 250)
        throw new Error(
          `SMTP rejected message: ${done.code} ${done.lines.join(" ").slice(0, 200)}`,
        );
      conn.write("QUIT\r\n");
    } finally {
      conn.sock.destroy();
    }
  };
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, rej) => {
    timer = setTimeout(() => rej(new Error("SMTP timed out")), cfg.timeoutMs ?? 15_000);
  });
  try {
    await Promise.race([work(), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function smtpConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): (SmtpConfig & { from: string }) | null {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS } = env;
  if (!SMTP_HOST) return null;
  const port = Number(env.SMTP_PORT) > 0 ? Number(env.SMTP_PORT) : 587;
  const from = env.SMTP_FROM || env.SMTP_USER || "";
  if (!from) return null;
  return {
    host: SMTP_HOST,
    port,
    user: SMTP_USER || undefined,
    pass: SMTP_PASS || undefined,
    secure: env.SMTP_SECURE ? env.SMTP_SECURE === "true" : port === 465,
    from,
  };
}
