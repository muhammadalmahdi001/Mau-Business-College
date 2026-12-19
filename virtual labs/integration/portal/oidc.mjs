// @ts-check
// INT-190 (PRD-PRT-03): OpenID Connect adapter. Authorisation-code flow with PKCE (S256), an ID-token validator (issuer, audience, expiry,
// nonce, signature against the provider's JWKS; only RS256 and ES256, never "none" or HMAC), and a mapper that turns the validated token
// into the SAME portal assertion the portal-SSO path already accepts (INT-135). So the labs still verify everything with their own code and
// the only new thing is "who authenticates": an OIDC provider chosen by the institution.
//   GET /api/v1/integration/auth/oidc/start     -> 302 to the provider
//   GET /api/v1/integration/auth/oidc/callback  -> 302 to /platform/#assertion=...  (platform.js posts it to /auth/portal-sso)
import { createHash, randomBytes, createPublicKey, verify as cryptoVerify } from "node:crypto";
import { HttpError } from "../sso/sso.mjs";
import { issuePortalAssertion } from "./portal-sso.mjs";
import { resolvePortalRole } from "../authentication/role-table.mjs";
import { sha256 } from "../../shared/utilities/sig.mjs";

const b64u = (b) => Buffer.from(b).toString("base64url"),
  ALGS = new Set(["RS256", "ES256"]);
const trimSlash = (s) => String(s).replace(/\/+$/, "");
const rand = (n) => randomBytes(n).toString("base64url");

/** Pure ID-token validation (exported so it can be fuzzed and unit-tested without a network). Returns the claims or throws HttpError(401). */
export function verifyIdToken(
  jwt,
  { jwks, issuer, clientId, nonce, now = Date.now(), skewSec = 60 },
) {
  const bad = (m) => {
    throw new HttpError(401, `id_token rejected: ${m}`);
  };
  const parts = String(jwt || "").split(".");
  if (parts.length !== 3 || parts.some((p) => !p)) bad("not a compact JWT");
  let header, claims;
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString());
    claims = JSON.parse(Buffer.from(parts[1], "base64url").toString());
  } catch {
    bad("not valid JSON");
  }
  if (!header || typeof header !== "object" || !claims || typeof claims !== "object")
    bad("malformed");
  if (!ALGS.has(header.alg)) bad(`algorithm "${header.alg}" is not accepted`);
  const keys = (jwks?.keys || []).filter(
    (k) =>
      (header.kid ? k.kid === header.kid : true) &&
      (!k.use || k.use === "sig") &&
      (!k.alg || k.alg === header.alg) &&
      k.kty === (header.alg === "RS256" ? "RSA" : "EC"),
  );
  if (!keys.length || (!header.kid && keys.length > 1)) bad("no matching signing key");
  let ok = false;
  try {
    const key = createPublicKey({ key: keys[0], format: "jwk" }),
      data = Buffer.from(`${parts[0]}.${parts[1]}`),
      sig = Buffer.from(parts[2], "base64url");
    ok =
      header.alg === "RS256"
        ? cryptoVerify("sha256", data, key, sig)
        : cryptoVerify("sha256", data, { key, dsaEncoding: "ieee-p1363" }, sig);
  } catch {
    ok = false;
  }
  if (!ok) bad("signature invalid");
  if (typeof claims.iss !== "string" || trimSlash(claims.iss) !== trimSlash(issuer))
    bad("wrong issuer");
  const aud = [].concat(claims.aud ?? []);
  if (!aud.includes(clientId)) bad("wrong audience");
  if (aud.length > 1 && claims.azp !== clientId) bad("azp does not match the client");
  const t = Math.floor(now / 1000);
  if (!Number.isFinite(claims.exp) || claims.exp < t - skewSec) bad("expired");
  if (claims.nbf !== undefined && (!Number.isFinite(claims.nbf) || claims.nbf > t + skewSec))
    bad("not yet valid");
  if (claims.iat !== undefined && (!Number.isFinite(claims.iat) || claims.iat > t + skewSec))
    bad("issued in the future");
  if (!nonce || claims.nonce !== nonce) bad("nonce mismatch");
  if (typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128)
    bad("missing subject");
  return claims;
}

export class OidcClient {
  constructor({ cfg, store, audit, fetchFn = fetch, now = () => Date.now() }) {
    this.cfg = cfg;
    this.s = store;
    this.audit = audit;
    this.f = fetchFn;
    this.now = now;
    this.disc = null;
    this.jwks = null;
    this.jwksAt = 0;
  }
  get enabled() {
    const o = this.cfg.oidc;
    return !!(o.issuer && o.clientId && o.redirectUri && this.cfg.secrets.portalSso);
  }
  async getJson(url) {
    let r;
    try {
      r = await this.f(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new HttpError(502, "identity provider is unreachable", { code: "idp_unreachable" });
    }
    if (r.status !== 200)
      throw new HttpError(502, `identity provider answered ${r.status}`, { code: "idp_error" });
    try {
      return await r.json();
    } catch {
      throw new HttpError(502, "identity provider sent invalid JSON");
    }
  }
  async discover() {
    if (this.disc && this.now() < this.disc.until) return this.disc.doc;
    const o = this.cfg.oidc,
      doc = await this.getJson(`${trimSlash(o.issuer)}/.well-known/openid-configuration`);
    if (trimSlash(doc.issuer || "") !== trimSlash(o.issuer))
      throw new HttpError(502, "identity provider issuer does not match configuration");
    for (const k of ["authorization_endpoint", "token_endpoint", "jwks_uri"]) {
      if (typeof doc[k] !== "string") throw new HttpError(502, `provider metadata lacks ${k}`);
      if (!doc[k].startsWith("https://") && !o.allowInsecureIssuer)
        throw new HttpError(502, `${k} must be https`);
    }
    this.disc = { doc, until: this.now() + 600000 };
    return doc;
  }
  async keys(force = false) {
    if (!force && this.jwks && this.now() - this.jwksAt < 600000) return this.jwks;
    if (force) {
      if (this.now() - (this.forcedAt || 0) < 30000) return this.jwks;
      this.forcedAt = this.now();
    } // an unknown kid may trigger one refresh per 30 s, never a flood of them
    this.jwks = await this.getJson((await this.discover()).jwks_uri);
    this.jwksAt = this.now();
    return this.jwks;
  }
  async start(returnTo = null) {
    if (!this.enabled)
      throw new HttpError(404, "OIDC sign-in is not configured", { code: "oidc_disabled" });
    const doc = await this.discover(),
      o = this.cfg.oidc,
      verifier = rand(32),
      state = rand(24),
      nonce = rand(16),
      t = Math.floor(this.now() / 1000);
    this.s.run("DELETE FROM oidc_pending WHERE exp < ?", t);
    if (this.s.get("SELECT COUNT(*) n FROM oidc_pending").n >= 5000)
      throw new HttpError(429, "too many sign-ins in progress");
    this.s.run(
      "INSERT INTO oidc_pending(state_hash,nonce,verifier,exp,return_to) VALUES (?,?,?,?,?)",
      sha256(state),
      nonce,
      verifier,
      t + 600,
      returnTo,
    );
    const u = new URL(doc.authorization_endpoint);
    for (const [k, v] of Object.entries({
      response_type: "code",
      client_id: o.clientId,
      redirect_uri: o.redirectUri,
      scope: o.scopes,
      state,
      nonce,
      code_challenge: b64u(createHash("sha256").update(verifier).digest()),
      code_challenge_method: "S256",
    }))
      u.searchParams.set(k, v);
    return u.toString();
  }
  async callback({ code, state, error }) {
    if (!this.enabled)
      throw new HttpError(404, "OIDC sign-in is not configured", { code: "oidc_disabled" });
    if (error) {
      this.audit.record("anonymous", "login.oidc_denied", null, {
        reason: String(error).slice(0, 60),
      });
      throw new HttpError(401, "the identity provider refused the sign-in");
    }
    if (
      typeof code !== "string" ||
      typeof state !== "string" ||
      code.length > 2048 ||
      state.length > 256
    )
      throw new HttpError(400, "code and state are required");
    const row = this.s.tx(() => {
      const r = this.s.get("SELECT * FROM oidc_pending WHERE state_hash=?", sha256(state));
      if (r) this.s.run("DELETE FROM oidc_pending WHERE state_hash=?", sha256(state));
      return r;
    }); // one use, whatever happens next
    if (!row || row.exp < Math.floor(this.now() / 1000))
      throw new HttpError(400, "sign-in request is unknown or expired; start again", {
        code: "oidc_state_invalid",
      });
    const o = this.cfg.oidc,
      doc = await this.discover(),
      form = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: o.redirectUri,
        client_id: o.clientId,
        code_verifier: row.verifier,
      });
    if (o.clientSecret) form.set("client_secret", o.clientSecret);
    let r;
    try {
      r = await this.f(doc.token_endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: form,
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new HttpError(502, "identity provider is unreachable", { code: "idp_unreachable" });
    }
    const tok = await r.json().catch(() => null);
    if (r.status !== 200 || !tok?.id_token) {
      this.audit.record("anonymous", "login.oidc_denied", null, {
        reason: `token_endpoint_${r.status}`,
      });
      throw new HttpError(401, "the identity provider did not return an ID token");
    }
    const opts = {
      issuer: o.issuer,
      clientId: o.clientId,
      nonce: row.nonce,
      now: this.now(),
      skewSec: o.skewSec,
    };
    let claims;
    try {
      claims = verifyIdToken(tok.id_token, { ...opts, jwks: await this.keys() });
    } catch (e) {
      if (/no matching signing key/.test(e.message))
        claims = verifyIdToken(tok.id_token, { ...opts, jwks: await this.keys(true) });
      else throw e;
    } // key rollover: refresh once
    const roleRaw = [].concat(claims[o.roleClaim] ?? []).map(String),
      hit = roleRaw.map((x) => resolvePortalRole(x, this.cfg.roleMap)).find(Boolean);
    if (!hit) {
      this.audit.record("anonymous", "login.oidc_denied", null, { reason: "role_not_mapped" });
      throw new HttpError(403, "your portal role is not mapped to a Lab role", {
        code: "role_not_mapped",
      });
    }
    const reg =
      typeof claims.registration_number === "string"
        ? claims.registration_number.slice(0, 64)
        : undefined;
    const assertion = issuePortalAssertion(
      {
        expiresAt: Math.floor(this.now() / 1000) + 300,
        nonce: rand(16),
        ...(hit.subject === "student"
          ? { portalStudentId: claims.sub, ...(reg ? { registrationNumber: reg } : {}) }
          : { portalTrainerId: claims.sub }),
      },
      this.cfg.secrets.portalSso,
    );
    this.audit.record("gateway", "login.oidc_issued", sha256(claims.sub).slice(0, 16), {
      subject_kind: hit.subject,
      vbl_role: hit.vbl,
    });
    return { assertion, return_to: row.return_to };
  }
}
