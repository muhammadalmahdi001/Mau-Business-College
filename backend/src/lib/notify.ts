import { redactSubject } from "./subject-redaction.js";
// Notification dispatch. Email goes out over SMTP (lib/smtp-client.ts) and SMS through Africa's Talking
// when credentials are configured; otherwise the call reports sent:false with a reason instead of
// pretending delivery succeeded. A4: the SMTP and SMS branches used to log "would send" and return
// sent:true, so nothing was ever delivered.
import { guardedFetch } from "./circuit-breaker-core.js"; // A39 PERF029
import { sendSmtp, smtpConfigFromEnv } from "./smtp-client.js";

type Channel = "email" | "sms" | "push" | "in_app";
export type DispatchInput = { channel: Channel; to: string; title: string; body: string };
export type DispatchResult = { sent: boolean; reason?: string };

/** Africa's Talking expects +<country code><number>; Kenyan local forms (07xx, 01xx, 7xx) are normalised. */
export function normaliseMsisdn(raw: string): string | null {
  const d = raw.replace(/[\s()-]/g, "");
  if (/^\+\d{9,15}$/.test(d)) return d;
  if (/^254\d{9}$/.test(d)) return `+${d}`;
  if (/^0[17]\d{8}$/.test(d)) return `+254${d.slice(1)}`;
  if (/^[17]\d{8}$/.test(d)) return `+254${d}`;
  return null;
}

export async function sendSms(
  input: DispatchInput,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = guardedFetch("sms-gateway"),
): Promise<DispatchResult> {
  // A39 PERF029: SMS calls go through a circuit breaker
  const {
    AFRICASTALKING_API_KEY: key,
    AFRICASTALKING_USERNAME: username,
    AFRICASTALKING_SENDER_ID: sender,
  } = env;
  if (!key || !username) {
    console.log(`[notify:sms:not-configured] to=${input.to}`);
    return { sent: false, reason: "Africa's Talking (or equivalent) SMS gateway not configured" };
  }
  const to = normaliseMsisdn(input.to);
  if (!to) return { sent: false, reason: "Invalid phone number" };
  // B8 ADS-011: SMS_GATEWAY_BASE_URL lets a college point at a proxy or another Africa's Talking-compatible gateway.
  // It must be https (plain http is accepted only for a loopback address, used for local testing).
  const custom = env.SMS_GATEWAY_BASE_URL?.trim().replace(/\/+$/, "");
  if (
    custom &&
    !/^https:\/\//i.test(custom) &&
    !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(custom)
  )
    return { sent: false, reason: "SMS_GATEWAY_BASE_URL must be https" };
  const base =
    custom ||
    (username === "sandbox"
      ? "https://api.sandbox.africastalking.com"
      : "https://api.africastalking.com");
  const form = new URLSearchParams({
    username,
    to,
    message: `${input.title}: ${input.body}`.slice(0, 600),
  });
  if (sender) form.set("from", sender);
  try {
    const res = await fetchImpl(`${base}/version1/messaging`, {
      method: "POST",
      headers: {
        apiKey: key,
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: form.toString(),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { sent: false, reason: `SMS gateway returned HTTP ${res.status}` };
    const json = (await res.json().catch(() => null)) as {
      SMSMessageData?: { Recipients?: { statusCode?: number; status?: string }[] };
    } | null;
    const r = json?.SMSMessageData?.Recipients?.[0];
    if (r && typeof r.statusCode === "number" && ![100, 101, 102].includes(r.statusCode))
      return { sent: false, reason: `SMS rejected: ${r.status ?? r.statusCode}` };
    if (!r) return { sent: false, reason: "SMS gateway did not accept the message" };
    return { sent: true };
  } catch (e) {
    return {
      sent: false,
      reason: `SMS gateway unreachable: ${e instanceof Error ? e.message : "error"}`,
    };
  }
}

// A35 COM023–COM031: every dispatch passes the delivery pipeline. The pipeline (lib/delivery-core.ts) registers a gate (bounced addresses are not
// tried again) and an observer (each attempt is recorded, failures are retried with backoff). Without hooks (tests) this behaves as before.
type DispatchHooks = {
  gate?: (i: DispatchInput) => Promise<string | null>;
  observe?: (i: DispatchInput, r: DispatchResult) => Promise<void>;
};
let hooks: DispatchHooks = {};
export function setDispatchHooks(h: DispatchHooks) {
  hooks = h;
}
export async function dispatchNotification(raw: DispatchInput): Promise<DispatchResult> {
  const input: DispatchInput = { ...raw, title: redactSubject(raw.title) }; // B8 NTF-010: no personal details in a subject line
  const blocked = hooks.gate ? await hooks.gate(input).catch(() => null) : null;
  if (blocked) {
    const r = { sent: false, reason: blocked };
    await hooks.observe?.(input, r).catch(() => undefined);
    return r;
  }
  const result = await dispatchRaw(input);
  await hooks.observe?.(input, result).catch(() => undefined);
  return result;
}
export async function dispatchRaw(raw: DispatchInput): Promise<DispatchResult> {
  const input: DispatchInput = { ...raw, title: redactSubject(raw.title) }; // B8 NTF-010: the lowest send point, so no caller can skip it
  if (input.channel === "email") {
    const cfg = smtpConfigFromEnv();
    if (!cfg) {
      console.log(`[notify:email:not-configured] to=${input.to} subject=${input.title}`);
      return { sent: false, reason: "SMTP not configured" };
    }
    try {
      await sendSmtp(cfg, { from: cfg.from, to: input.to, subject: input.title, text: input.body });
      return { sent: true };
    } catch (e) {
      console.error(`[notify:email:failed] to=${input.to} ${e instanceof Error ? e.message : e}`);
      return { sent: false, reason: "Email delivery failed" };
    }
  }
  if (input.channel === "sms") return sendSms(input);
  // push / in_app are stored and read via the Notification table only.
  return { sent: true };
}
