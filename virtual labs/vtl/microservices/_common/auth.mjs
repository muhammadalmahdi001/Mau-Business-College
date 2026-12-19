// Verifies the same HMAC-signed bearer tokens the VTL core issues (payload.signature,
// payload = base64url JSON {id,name,role,exp}). Constant-time comparison, expiry enforced.
// A second path accepts a service key so one microservice can call another on a user's behalf.
import crypto from "node:crypto";
import { HttpError } from "./http.mjs";

const sign = (secret, payload) => crypto.createHmac("sha256", secret).update(payload).digest("hex");
const safeEq = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};

export function issueToken(secret, user, ttlSec = 3600, extra = {}) {
  const body = {
    id: user.id,
    name: user.name,
    role: user.role,
    ...extra,
    exp: Math.floor(Date.now() / 1000) + ttlSec,
  };
  const p = Buffer.from(JSON.stringify(body)).toString("base64url");
  return `${p}.${sign(secret, p)}`;
}

export function verifyToken(secret, token) {
  const [p, sig] = String(token || "").split(".");
  if (!p || !sig || !safeEq(sig, sign(secret, p)))
    throw new HttpError(401, "Invalid or missing token");
  let u;
  try {
    u = JSON.parse(Buffer.from(p, "base64url").toString("utf8"));
  } catch {
    throw new HttpError(401, "Invalid or missing token");
  }
  if (!u || typeof u.id !== "string" || !u.exp || u.exp < Date.now() / 1000)
    throw new HttpError(401, "Token expired");
  if (!["student", "trainer", "admin"].includes(u.role)) throw new HttpError(401, "Unknown role");
  return { id: u.id, name: u.name || u.id, role: u.role, scope: u.scope || null };
}

export function bearerFrom(req, url) {
  const h = req.headers.authorization;
  if (h && /^Bearer /i.test(h)) return h.slice(7).trim();
  return url?.searchParams.get("token") || "";
}

export function makeAuthenticator({ secret, serviceKey }) {
  return async (req, url) => {
    if (
      serviceKey &&
      req.headers["x-vtl-service-key"] &&
      safeEq(req.headers["x-vtl-service-key"], serviceKey)
    ) {
      return {
        id: String(req.headers["x-vtl-user"] || "service"),
        name: "Service",
        role: "admin",
        service: true,
      };
    }
    return verifyToken(secret, bearerFrom(req, url));
  };
}

export const safeId = (s) => /^[A-Za-z0-9._-]{1,64}$/.test(String(s)) && !String(s).startsWith(".");
