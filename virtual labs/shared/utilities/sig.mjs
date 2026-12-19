// HMAC request/event signing shared by the gateway, the event bus and the tests.
// Scheme (same shape VTL portal routes and VBL webhooks already use): hex HMAC-SHA256 over `${timestamp}.${body}`.
import { createHmac, timingSafeEqual, randomUUID, createHash } from "node:crypto";
export const hmacHex = (secret, data) => createHmac("sha256", secret).update(data).digest("hex");
export const sha256 = (data) => createHash("sha256").update(data).digest("hex");
export const safeEq = (a, b) => {
  const x = Buffer.from(String(a)),
    y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
export const signBody = (secret, body, ts = Math.floor(Date.now() / 1000)) => ({
  timestamp: String(ts),
  signature: hmacHex(secret, `${ts}.${body}`),
});
export function verifyBody(
  secret,
  { timestamp, signature },
  body,
  { windowSec = 300, now = Date.now() } = {},
) {
  if (!secret) return { ok: false, reason: "no secret configured for this source" };
  if (!/^\d{9,12}$/.test(String(timestamp || "")))
    return { ok: false, reason: "missing or malformed timestamp" };
  if (Math.abs(now / 1000 - Number(timestamp)) > windowSec)
    return { ok: false, reason: "timestamp outside replay window" };
  if (!signature || !safeEq(hmacHex(secret, `${timestamp}.${body}`), signature))
    return { ok: false, reason: "signature mismatch" };
  return { ok: true };
}
export const newId = (prefix) => `${prefix}_${randomUUID().replace(/-/g, "")}`;
