import { defineService, ensure } from "../../core/service";
import { sha256Hex } from "../../core/hash";

export interface EmailInput {
  from: string;
  to: string[];
  replyTo?: string;
  subject: string;
  text: string;
  html?: string;
  domain: string;
}
export interface EmailOutput {
  raw: string;
  messageId: string;
  multipart: boolean;
  recipients: number;
}

const ADDR = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const b64 = (s: string) => {
  const u = new TextEncoder().encode(s);
  let o = "";
  const T = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  for (let i = 0; i < u.length; i += 3) {
    const n = (u[i] << 16) | ((u[i + 1] ?? 0) << 8) | (u[i + 2] ?? 0);
    o +=
      T[(n >> 18) & 63] +
      T[(n >> 12) & 63] +
      (i + 1 < u.length ? T[(n >> 6) & 63] : "=") +
      (i + 2 < u.length ? T[n & 63] : "=");
  }
  return o;
};
export function encodeHeader(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s)) return s;
  const parts: string[] = [];
  const chars = [...s];
  for (let i = 0; i < chars.length; i += 20)
    parts.push(`=?UTF-8?B?${b64(chars.slice(i, i + 20).join(""))}?=`);
  return parts.join("\r\n ");
}
export function quotedPrintable(s: string): string {
  const bytes = new TextEncoder().encode(s.replace(/\r\n?/g, "\n"));
  const lines: string[] = [];
  let cur = "";
  const push = (tok: string) => {
    if (cur.length + tok.length > 75) {
      lines.push(cur + "=");
      cur = "";
    }
    cur += tok;
  };
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 10) {
      if (cur.endsWith(" ") || cur.endsWith("\t")) {
        const last = cur.slice(-1);
        cur =
          cur.slice(0, -1) + "=" + last.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0");
      }
      lines.push(cur);
      cur = "";
      continue;
    }
    push(
      (b >= 33 && b <= 126 && b !== 61) || b === 32 || b === 9
        ? String.fromCharCode(b)
        : "=" + b.toString(16).toUpperCase().padStart(2, "0"),
    );
  }
  lines.push(cur);
  return lines.join("\r\n");
}

/** Builds a standards-shaped email (RFC 5322 headers, RFC 2047 subject, quoted-printable body, multipart/alternative when HTML is given); rejects header injection. */
export default defineService<EmailInput, EmailOutput>(
  {
    code: "POE-NOT-011",
    name: "Support email notifications through existing services",
    roles: ["system_admin", "programme_coordinator", "qa_officer"],
  },
  ({ from, to, replyTo, subject, text, html, domain }, ctx) => {
    ensure(to.length > 0 && to.length <= 50, "give 1 to 50 recipients");
    for (const h of [from, replyTo ?? "", subject, ...to])
      ensure(!/[\r\n]/.test(h), "headers cannot contain line breaks");
    for (const a of [from, ...to, ...(replyTo ? [replyTo] : [])])
      ensure(ADDR.test(a), `'${a}' is not a valid email address`);
    ensure(
      subject.trim().length > 0 && subject.length <= 200,
      "subject must be 1 to 200 characters",
    );
    ensure(/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain), "domain is invalid");
    const messageId = `<${sha256Hex(`${from}|${to.join(",")}|${subject}|${ctx.now().toISOString()}`).slice(0, 24)}@${domain}>`;
    const base = [
      `From: ${from}`,
      `To: ${to.join(", ")}`,
      ...(replyTo ? [`Reply-To: ${replyTo}`] : []),
      `Subject: ${encodeHeader(subject)}`,
      `Date: ${ctx.now().toUTCString()}`,
      `Message-ID: ${messageId}`,
      "MIME-Version: 1.0",
    ];
    let raw: string;
    if (html) {
      const boundary = "poe-" + sha256Hex(messageId).slice(0, 20);
      raw = [
        ...base,
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        "",
        `--${boundary}`,
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: quoted-printable",
        "",
        quotedPrintable(text),
        `--${boundary}`,
        "Content-Type: text/html; charset=UTF-8",
        "Content-Transfer-Encoding: quoted-printable",
        "",
        quotedPrintable(html),
        `--${boundary}--`,
        "",
      ].join("\r\n");
    } else
      raw = [
        ...base,
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: quoted-printable",
        "",
        quotedPrintable(text),
        "",
      ].join("\r\n");
    return { raw, messageId, multipart: !!html, recipients: to.length };
  },
);
