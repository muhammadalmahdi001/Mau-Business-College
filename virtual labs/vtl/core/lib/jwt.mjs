// JWT / JWKS verification with node:crypto only. Algorithm allow-list (never "none", never HMAC with a public key), kid selection,
// JWKS cache with TTL and a rate-limited refetch when an unknown kid appears (key rotation), SSRF-aware fetching.
import crypto from "node:crypto";
import { VErr } from "../util.mjs";
const ALGS = {
  RS256: { h: "sha256", kty: "RSA" },
  RS384: { h: "sha384", kty: "RSA" },
  RS512: { h: "sha512", kty: "RSA" },
  ES256: { h: "sha256", kty: "EC", crv: "P-256" },
  ES384: { h: "sha384", kty: "EC", crv: "P-384" },
};
const b64 = (s) => Buffer.from(s, "base64url");
export function decodeJwt(token) {
  const parts = String(token || "")
    .trim()
    .split(".");
  if (parts.length !== 3 || parts.some((p) => !/^[\w-]*$/.test(p)))
    throw new VErr("not a JWT: expected three base64url parts");
  let header, payload;
  try {
    header = JSON.parse(b64(parts[0]).toString("utf8"));
    payload = JSON.parse(b64(parts[1]).toString("utf8"));
  } catch {
    throw new VErr("JWT header or payload is not valid JSON");
  }
  return { header, payload, signingInput: `${parts[0]}.${parts[1]}`, signature: b64(parts[2]) };
}
export function verifyJwtSignature(token, jwks, { algs = ["RS256"] } = {}) {
  const j = decodeJwt(token),
    alg = j.header.alg;
  if (!alg || alg === "none" || /^HS/i.test(alg))
    throw new VErr(
      `algorithm "${alg}" is not accepted (no unsigned or HMAC tokens from a platform with a public key set)`,
      undefined,
      401,
    );
  if (!algs.includes(alg) || !ALGS[alg])
    throw new VErr(
      `algorithm ${alg} is not in the allowed list ${algs.join(", ")}`,
      undefined,
      401,
    );
  const keys = (jwks?.keys || []).filter(
    (k) =>
      k.kty === ALGS[alg].kty &&
      (!k.use || k.use === "sig") &&
      (!k.alg || k.alg === alg) &&
      (!ALGS[alg].crv || k.crv === ALGS[alg].crv),
  );
  const cands = j.header.kid
    ? keys.filter((k) => k.kid === j.header.kid)
    : keys.length === 1
      ? keys
      : [];
  if (!cands.length)
    throw Object.assign(
      new VErr(
        j.header.kid
          ? `no key with kid "${j.header.kid}" in the key set`
          : "token has no kid and the key set has several keys",
        undefined,
        401,
      ),
      { unknownKid: true },
    );
  for (const k of cands) {
    let ok = false;
    try {
      const key = crypto.createPublicKey({ key: k, format: "jwk" });
      ok = crypto.verify(
        ALGS[alg].h,
        Buffer.from(j.signingInput),
        alg.startsWith("ES") ? { key, dsaEncoding: "ieee-p1363" } : key,
        j.signature,
      );
    } catch {
      ok = false;
    }
    if (ok) return { header: j.header, payload: j.payload, kid: k.kid || null, alg };
  }
  throw new VErr("signature verification failed", undefined, 401);
}
export class JwksCache {
  constructor({
    ttlMs = 600000,
    minRefetchMs = 30000,
    fetchImpl = fetchJwks,
    now = () => Date.now(),
  } = {}) {
    this.ttl = ttlMs;
    this.minRefetch = minRefetchMs;
    this.fetchImpl = fetchImpl;
    this.now = now;
    this.m = new Map();
  }
  async get(url, { force = false, allowInsecureLocal = false } = {}) {
    const e = this.m.get(url);
    if (e && !force && this.now() - e.at < this.ttl) return { jwks: e.jwks, source: "cache" };
    if (e && force && this.now() - e.at < this.minRefetch)
      return { jwks: e.jwks, source: "cache (refetch rate-limited)" };
    const jwks = await this.fetchImpl(url, { allowInsecureLocal });
    this.m.set(url, { jwks, at: this.now() });
    return { jwks, source: "network" };
  }
  // Verify; on an unknown kid refetch once (platform rotated its keys), then fail.
  async verify(token, url, opts = {}) {
    let { jwks, source } = await this.get(url, opts);
    try {
      return { ...verifyJwtSignature(token, jwks, opts), keySource: source };
    } catch (e) {
      if (!e.unknownKid || source === "network") throw e;
      ({ jwks, source } = await this.get(url, { ...opts, force: true }));
      return { ...verifyJwtSignature(token, jwks, opts), keySource: source + " after kid miss" };
    }
  }
}
export async function fetchJwks(
  url,
  { allowInsecureLocal = false, timeoutMs = 5000, maxBytes = 200000 } = {},
) {
  let u;
  try {
    u = new URL(url);
  } catch {
    throw new VErr("jwksUrl is not a valid URL");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (u.protocol !== "https:" && !(allowInsecureLocal && local && u.protocol === "http:"))
    throw new VErr("JWKS must be fetched over https (http only for loopback in tests)");
  if (
    !allowInsecureLocal &&
    (local ||
      /^(10|127|192\.168|169\.254)\./.test(u.hostname) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(u.hostname))
  )
    throw new VErr("JWKS URL points at a private address: refused (SSRF protection)");
  const ac = new AbortController(),
    t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const r = await fetch(u, {
      signal: ac.signal,
      redirect: "error",
      headers: { accept: "application/json" },
    });
    if (!r.ok) throw new VErr(`JWKS fetch failed: HTTP ${r.status}`);
    const text = await r.text();
    if (text.length > maxBytes) throw new VErr("JWKS response too large");
    const j = JSON.parse(text);
    if (!Array.isArray(j.keys)) throw new VErr("response is not a JWKS (no keys array)");
    return j;
  } catch (e) {
    if (e instanceof VErr) throw e;
    throw new VErr(`JWKS fetch failed: ${e.name === "AbortError" ? "timeout" : e.message}`);
  } finally {
    clearTimeout(t);
  }
}
export const signJwt = (payload, privateKey, { kid, alg = "RS256" } = {}) => {
  const h = Buffer.from(JSON.stringify({ alg, typ: "JWT", ...(kid ? { kid } : {}) })).toString(
      "base64url",
    ),
    p = Buffer.from(JSON.stringify(payload)).toString("base64url"),
    s = crypto
      .sign(
        ALGS[alg].h,
        Buffer.from(`${h}.${p}`),
        alg.startsWith("ES") ? { key: privateKey, dsaEncoding: "ieee-p1363" } : privateKey,
      )
      .toString("base64url");
  return `${h}.${p}.${s}`;
};
export const publicJwk = (publicKey, kid) => ({
  ...publicKey.export({ format: "jwk" }),
  kid,
  use: "sig",
});
