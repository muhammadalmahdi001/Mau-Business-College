// SMS gateway adapters over HTTP(S): africastalking, twilio, generic JSON. Credentials are passed in, never stored.
import { VErr } from "../util.mjs";
import { E164_RE } from "./smtp.mjs";
export class SmsError extends VErr {
  constructor(m, permanent, code) {
    super(m, { code }, 502);
    this.permanent = permanent;
    this.smsCode = code;
  }
}
const post = async (url, { headers, body, timeoutMs = 8000, allowInsecureLocal }) => {
  const u = new URL(url);
  const local = ["127.0.0.1", "localhost"].includes(u.hostname);
  if (u.protocol !== "https:" && !(allowInsecureLocal && local))
    throw new SmsError("SMS gateway must use https", true);
  const ac = new AbortController(),
    t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(u, {
        method: "POST",
        headers,
        body,
        signal: ac.signal,
        redirect: "error",
      }),
      text = await r.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not JSON */
    }
    return { status: r.status, json, text: text.slice(0, 500) };
  } catch (e) {
    throw new SmsError(
      `SMS gateway unreachable: ${e.name === "AbortError" ? "timeout" : e.message}`,
      false,
    );
  } finally {
    clearTimeout(t);
  }
};
export async function sendSms({
  provider,
  baseUrl,
  apiKey,
  username,
  accountSid,
  authToken,
  from,
  to,
  message,
  allowInsecureLocal = false,
}) {
  if (!E164_RE.test(to)) throw new SmsError(`recipient ${to} is not E.164 (+254712345678)`, true);
  if (!message || message.length > 1000)
    throw new SmsError("message must be 1-1000 characters", true);
  const segments = /^[\x00-\x7f]*$/.test(message)
      ? Math.ceil(message.length / 153) || 1
      : Math.ceil(message.length / 67) || 1,
    o = { allowInsecureLocal };
  if (provider === "africastalking") {
    const r = await post(`${baseUrl || "https://api.africastalking.com"}/version1/messaging`, {
      ...o,
      headers: {
        apiKey,
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ username, to, message, ...(from ? { from } : {}) }),
    });
    const rc = r.json?.SMSMessageData?.Recipients?.[0];
    if (r.status >= 500) throw new SmsError(`gateway error HTTP ${r.status}`, false, r.status);
    if (r.status >= 400 || !rc)
      throw new SmsError(
        `gateway rejected the request: HTTP ${r.status} ${r.text.slice(0, 120)}`,
        true,
        r.status,
      );
    if (rc.statusCode !== 101 && rc.statusCode !== 100 && rc.statusCode !== 102)
      throw new SmsError(
        `gateway status ${rc.statusCode}: ${rc.status}`,
        rc.statusCode >= 400 && rc.statusCode !== 502,
        rc.statusCode,
      );
    return { id: rc.messageId, status: "queued", segments, cost: rc.cost };
  }
  if (provider === "twilio") {
    const r = await post(
      `${baseUrl || "https://api.twilio.com"}/2010-04-01/Accounts/${accountSid}/Messages.json`,
      {
        ...o,
        headers: {
          Authorization: "Basic " + Buffer.from(`${accountSid}:${authToken}`).toString("base64"),
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ To: to, From: from, Body: message }),
      },
    );
    if (r.status >= 500) throw new SmsError(`gateway error HTTP ${r.status}`, false, r.status);
    if (r.status >= 400)
      throw new SmsError(
        `gateway rejected: ${r.json?.message || r.text.slice(0, 120)}`,
        r.status !== 429,
        r.json?.code || r.status,
      );
    return { id: r.json.sid, status: r.json.status || "queued", segments };
  }
  if (provider === "generic") {
    const r = await post(baseUrl, {
      ...o,
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({ to, message, from }),
    });
    if (r.status >= 500 || r.status === 429)
      throw new SmsError(`gateway error HTTP ${r.status}`, false, r.status);
    if (r.status >= 400) throw new SmsError(`gateway rejected: HTTP ${r.status}`, true, r.status);
    return { id: r.json?.id || null, status: r.json?.status || "queued", segments };
  }
  throw new SmsError(
    `unknown SMS provider "${provider}" (africastalking | twilio | generic)`,
    true,
  );
}
