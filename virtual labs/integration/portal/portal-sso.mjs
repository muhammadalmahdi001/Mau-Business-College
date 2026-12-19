// PRD-PRT-02 / INT-135: portal-issued sign-in. The main portal becomes the identity provider: it issues the SAME assertion shape VBL's own
// /integration/v1/sso already verifies (base64url(JSON claims) + "." + hex HMAC-SHA256), and the gateway
//   1. verifies it (signature, issuer, audience, expiry, subject) so junk never reaches VBL,
//   2. hands it to VBL's native /integration/v1/sso (VBL checks it again and enforces one-time use of the nonce),
//   3. builds the unified session exactly as the gateway login does: VBL token + a VTL token minted through VTL's own /portal/sso/exchange.
// Both labs therefore still verify everything with their own existing code; only the "who authenticates the person" step moved.
// With MAU_LOGIN_MODE=portal the gateway password login is retired (HTTP 403 login_retired).
import { createHmac } from "node:crypto";
import { safeEq } from "../../shared/utilities/sig.mjs";
import { HttpError } from "../sso/sso.mjs";

export const PORTAL_ISSUER = "kvbdtc-portal",
  VBL_AUDIENCE = "virtual-business-lab";

export function issuePortalAssertion(claims, secret) {
  const encoded = Buffer.from(
    JSON.stringify({ iss: PORTAL_ISSUER, aud: VBL_AUDIENCE, ...claims }),
  ).toString("base64url");
  return `${encoded}.${createHmac("sha256", secret).update(encoded).digest("hex")}`;
}

export function verifyPortalAssertion(assertion, secret, { now = Date.now() } = {}) {
  if (!secret)
    throw new HttpError(503, "portal sign-in is not configured on this gateway", {
      code: "portal_sso_not_configured",
    });
  const parts = String(assertion || "").split(".");
  if (parts.length !== 2) throw new HttpError(401, "malformed portal assertion");
  if (!safeEq(createHmac("sha256", secret).update(parts[0]).digest("hex"), parts[1]))
    throw new HttpError(401, "portal assertion signature invalid");
  let c;
  try {
    c = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  } catch {
    throw new HttpError(401, "portal assertion is not valid JSON");
  }
  if (c.iss !== PORTAL_ISSUER || c.aud !== VBL_AUDIENCE)
    throw new HttpError(401, "portal assertion has the wrong issuer or audience");
  if (!Number.isFinite(c.expiresAt) || c.expiresAt < now / 1000)
    throw new HttpError(401, "portal assertion expired");
  if (typeof c.nonce !== "string" || c.nonce.length < 8)
    throw new HttpError(401, "portal assertion has no usable nonce");
  if (!!c.portalStudentId === !!c.portalTrainerId)
    throw new HttpError(
      401,
      "portal assertion must name exactly one of portalStudentId or portalTrainerId",
    );
  if (c.expiresAt - now / 1000 > 900)
    throw new HttpError(401, "portal assertion lifetime exceeds 15 minutes");
  return c;
}

export async function portalLogin(sso, assertion, ip) {
  const claims = verifyPortalAssertion(assertion, sso.cfg.secrets.portalSso);
  const r = await (sso.gate
    ? sso.gate.run(() =>
        sso.call("vbl", "/integration/v1/sso", { method: "POST", body: { assertion } }),
      )
    : sso.call("vbl", "/integration/v1/sso", { method: "POST", body: { assertion } }));
  if (r.status !== 200 || !r.json?.token) {
    sso.audit.record("anonymous", "login.portal_denied", null, { status: r.status, ip });
    const why = {
      409: [409, "portal assertion already used"],
      404: [403, "this portal account has no matching Lab account yet"],
      503: [503, "portal sign-in is not configured on VBL (set PORTAL_SSO_SECRET)"],
    }[r.status];
    throw new HttpError(
      why?.[0] || (r.status === 401 ? 401 : 502),
      why?.[1] || r.json?.detail || r.json?.error || "portal sign-in refused",
    );
  }
  let s;
  try {
    s = await sso.session(r.json.token, false, ip);
  } catch (e) {
    await sso
      .call("vbl", "/api/v1/auth/logout", { method: "POST", token: r.json.token })
      .catch(() => {});
    throw e;
  }
  const portalId = claims.portalStudentId || claims.portalTrainerId;
  try {
    sso.s.run(
      "UPDATE identities SET portal_user_id=COALESCE(portal_user_id,?), updated_at=? WHERE unified_id=?",
      portalId,
      new Date().toISOString(),
      s.unified.unified_id,
    );
  } catch {
    /* portal id already bound to another identity: keep the existing binding */
  }
  sso.audit.record(s.unified.unified_id, "login.portal_sso", s.unified.unified_id, {
    ip,
    subject_kind: claims.portalStudentId ? "student" : "trainer",
  });
  return s;
}
