// A30 SUP001 — pure rules for the shared support-service bridge: HMAC signing, freshness, payload checks.
import { createHmac, timingSafeEqual } from "node:crypto";

export const BRIDGE_MAX_AGE_MS = 5 * 60 * 1000;
export const BRIDGE_STATUSES = ["open", "in_progress", "resolved", "escalated"] as const;

export type BridgeConfig = {
  configured: boolean;
  inbound: boolean;
  outbound: boolean;
  url: string | null;
};

export function bridgeConfig(env: NodeJS.ProcessEnv = process.env): BridgeConfig {
  const secret = !!env.SUPPORT_BRIDGE_SECRET,
    url = env.SUPPORT_BRIDGE_URL || null;
  return {
    configured: secret,
    inbound: secret,
    outbound: secret && !!url,
    url: url ? url.replace(/\/\/([^/@]+@)/, "//") : null,
  };
}

export function signBody(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
}

export function verifySignature(
  secret: string,
  timestamp: string | undefined,
  signature: string | undefined,
  rawBody: string,
  now = Date.now(),
): string | null {
  if (!timestamp || !signature) return "Missing signature headers.";
  const t = Number(timestamp);
  if (!Number.isFinite(t) || Math.abs(now - t) > BRIDGE_MAX_AGE_MS)
    return "Signature is too old or the timestamp is invalid.";
  const expected = Buffer.from(signBody(secret, timestamp, rawBody));
  const got = Buffer.from(signature);
  if (expected.length !== got.length || !timingSafeEqual(expected, got))
    return "Signature does not match.";
  return null;
}

export function checkInbound(p: {
  externalRef?: unknown;
  subject?: unknown;
  body?: unknown;
  status?: unknown;
  requesterEmail?: unknown;
}): string | null {
  if (typeof p.externalRef !== "string" || !/^[\w.:-]{3,80}$/.test(p.externalRef))
    return "externalRef must be 3-80 characters of letters, digits . : _ -";
  if (typeof p.requesterEmail !== "string" || !p.requesterEmail.includes("@"))
    return "requesterEmail is required.";
  if (typeof p.subject !== "string" || p.subject.trim().length < 2) return "subject is required.";
  if (typeof p.body !== "string" || p.body.trim().length < 2) return "body is required.";
  if (p.status !== undefined && !(BRIDGE_STATUSES as readonly string[]).includes(String(p.status)))
    return "Unknown status.";
  return null;
}
