// Portal integration primitives: signed service-to-service requests and portal-issued HS256 JWT exchange.
// Used by the gateway routes (/api/v1/portal/*) AND by PTL-101/PTL-103 so the services demonstrate the exact production logic.
import { createHmac, timingSafeEqual } from "node:crypto";
import { VErr } from "./util.mjs";
export const PORTAL_SECRET = () =>
  process.env.VTL_PORTAL_SECRET || process.env.VTL_SECRET || "dev-secret-change-me";
export const PORTAL_JWT_SECRET = () =>
  process.env.VTL_PORTAL_JWT_SECRET || process.env.VTL_SECRET || "dev-secret-change-me";
export const signRequest = (secret, ts, method, path, body = "") =>
  createHmac("sha256", secret)
    .update(`${ts}.${method.toUpperCase()}.${path}.${body}`)
    .digest("hex");
const safeEq = (a, b) => {
  const x = Buffer.from(String(a)),
    y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
export function verifyRequest({
  secret,
  ts,
  sig,
  method,
  path,
  body = "",
  now = Date.now(),
  skewSec = 300,
}) {
  if (!ts || !sig) return { ok: false, reason: "missing X-VTL-Timestamp or X-VTL-Signature" };
  const t = Number(ts);
  if (!Number.isFinite(t)) return { ok: false, reason: "timestamp is not a number" };
  if (Math.abs(now / 1000 - t) > skewSec)
    return { ok: false, reason: `timestamp outside the ${skewSec}s replay window` };
  return safeEq(signRequest(secret, ts, method, path, body), sig)
    ? { ok: true }
    : { ok: false, reason: "signature mismatch" };
}
const b64u = (o) =>
  Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
export const signJwt = (payload, secret) => {
  const h = b64u({ alg: "HS256", typ: "JWT" }),
    p = b64u(payload);
  return `${h}.${p}.${createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url")}`;
};
export const DEFAULT_ROLE_MAP = {
  student: "student",
  learner: "student",
  trainee: "student",
  lecturer: "trainer",
  trainer: "trainer",
  instructor: "trainer",
  hod: "trainer",
  admin: "admin",
  ict_admin: "admin",
};
export function exchangeJwt(
  jwt,
  {
    secret = PORTAL_JWT_SECRET(),
    issuer,
    audience,
    roleMap = DEFAULT_ROLE_MAP,
    now = Date.now(),
    skewSec = 60,
  } = {},
) {
  const parts = String(jwt || "").split(".");
  if (parts.length !== 3) throw new VErr("Malformed JWT", undefined, 401);
  let head, pay;
  try {
    head = JSON.parse(Buffer.from(parts[0], "base64url"));
    pay = JSON.parse(Buffer.from(parts[1], "base64url"));
  } catch {
    throw new VErr("JWT header/payload is not valid base64url JSON", undefined, 401);
  }
  if (head.alg !== "HS256")
    throw new VErr(
      `Rejected JWT algorithm "${head.alg}": only HS256 is accepted (alg=none and algorithm-confusion attacks refused)`,
      undefined,
      401,
    );
  const expect = createHmac("sha256", secret).update(`${parts[0]}.${parts[1]}`).digest("base64url");
  if (!safeEq(expect, parts[2])) throw new VErr("JWT signature invalid", undefined, 401);
  const n = now / 1000;
  if (pay.exp === undefined) throw new VErr("JWT has no exp claim", undefined, 401);
  if (pay.exp + skewSec < n) throw new VErr("JWT expired", undefined, 401);
  if (pay.nbf !== undefined && pay.nbf - skewSec > n)
    throw new VErr("JWT not yet valid (nbf)", undefined, 401);
  if (issuer && pay.iss !== issuer)
    throw new VErr(`Unexpected issuer "${pay.iss}"`, undefined, 401);
  if (audience && ![].concat(pay.aud ?? []).includes(audience))
    throw new VErr("Audience mismatch", undefined, 401);
  const role = roleMap[String(pay.role ?? pay.roles?.[0] ?? "").toLowerCase()];
  if (!role)
    throw new VErr(
      `Portal role "${pay.role}" has no VTL mapping: access denied (default-deny)`,
      undefined,
      403,
    );
  if (!pay.sub) throw new VErr("JWT has no sub claim", undefined, 401);
  return { id: String(pay.sub), name: String(pay.name || pay.sub), role };
}
