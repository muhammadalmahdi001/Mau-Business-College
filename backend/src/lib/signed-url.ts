// TP007 — short-lived signed URLs for uploaded media. A <video>/<audio>/<img>
// element can't send an Authorization header, so instead of a public static
// directory the API mints `/api/media/file/<id>?t=<expiry>.<hmac>` URLs, but
// only to callers who are allowed to see that lesson's content.

import { createHmac, timingSafeEqual } from "node:crypto";
import { resolveJwtSecret } from "./jwt-secret.js";

const SECRET = () => resolveJwtSecret();
export const DEFAULT_MEDIA_URL_TTL_SECONDS = 6 * 60 * 60;

function mac(assetId: string, expiresAt: number): string {
  return createHmac("sha256", `media-url:${SECRET()}`)
    .update(`${assetId}.${expiresAt}`)
    .digest("base64url");
}

export function signMediaToken(
  assetId: string,
  ttlSeconds = DEFAULT_MEDIA_URL_TTL_SECONDS,
  now = Date.now(),
): string {
  const expiresAt = Math.floor(now / 1000) + ttlSeconds;
  return `${expiresAt}.${mac(assetId, expiresAt)}`;
}

export function verifyMediaToken(assetId: string, token: unknown, now = Date.now()): boolean {
  if (typeof token !== "string") return false;
  const dot = token.indexOf(".");
  if (dot < 1) return false;
  const expiresAt = Number(token.slice(0, dot));
  const given = token.slice(dot + 1);
  if (!Number.isFinite(expiresAt) || expiresAt < Math.floor(now / 1000)) return false;
  const expected = mac(assetId, expiresAt);
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function mediaUrl(assetId: string, ttlSeconds = DEFAULT_MEDIA_URL_TTL_SECONDS): string {
  return `/api/media/file/${assetId}?t=${signMediaToken(assetId, ttlSeconds)}`;
}

// Quiz question media is stored long-term, but a signed link only lasts hours. These two helpers let a question keep a
// stable reference (`/api/media/file/<id>`, no token) and get a freshly signed link every time it is delivered.
const MEDIA_FILE_URL = /^\/api\/media\/file\/([A-Za-z0-9_-]+)(?:\?.*)?$/;

/** Strips the expiring `?t=` token from an uploaded-file link so only the stable reference is stored. Other URLs are untouched. */
export function canonicalMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = MEDIA_FILE_URL.exec(url.trim());
  return m ? `/api/media/file/${m[1]}` : url.trim();
}

/** Re-signs an uploaded-file link for delivery now. External https links pass through unchanged. */
export function refreshMediaUrl(
  url: string | null | undefined,
  ttlSeconds = DEFAULT_MEDIA_URL_TTL_SECONDS,
): string | null {
  if (!url) return null;
  const m = MEDIA_FILE_URL.exec(url);
  return m ? mediaUrl(m[1], ttlSeconds) : url;
}
