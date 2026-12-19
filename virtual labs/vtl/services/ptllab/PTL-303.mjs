import crypto from "node:crypto";
import { svc, f } from "../../core/define.mjs";
import { need } from "../../core/util.mjs";
import {
  decodeJwt,
  verifyJwtSignature,
  JwksCache,
  signJwt,
  publicJwk,
} from "../../core/lib/jwt.mjs";
const cache = new JwksCache();
export const checkToken = async ({ token, jwks, jwksUrl, algs }) => {
  need(token, "token is empty");
  if (jwks && (jwks.keys || []).length)
    return { ...verifyJwtSignature(token, jwks, { algs }), keySource: "inline JWKS" };
  need(jwksUrl, "give either an inline jwks or a jwksUrl");
  return cache.verify(token, jwksUrl, { algs });
};
export default svc({
  id: "PTL-303",
  lab: "PTLLAB",
  title: "JWT / LTI 1.3 ID-token signature verification against the platform JWKS",
  summary:
    'Verifies the cryptographic signature of an ID token (RS256/RS384/RS512, ES256/ES384) with node:crypto against the platform\'s public key set, supplied inline or fetched over https with caching, kid selection and one rate-limited refetch when the platform rotates keys. Unsigned ("none") and HMAC tokens are refused, so an attacker cannot downgrade the algorithm or sign with the public key. With no input it generates a key pair and proves the accept/reject behaviour: valid, tampered payload, wrong key, alg=none, alg confusion, unknown kid and key rotation.',
  actor: "admin",
  untested:
    "not run against a real LTI platform (Moodle, Canvas, Blackboard): verified with locally generated keys and a local JWKS endpoint, not with a production platform's key set and tokens.",
  fields: [
    f("token", "area", "", "ID token to verify (empty = self-test)"),
    f("jwks", "json", {}, "inline JWKS {keys:[...]}"),
    f("jwksUrl", "text", "", "https URL of the platform JWKS"),
    f("algorithms", "json", ["RS256"]),
  ],
  async run(i) {
    need(Array.isArray(i.algorithms) && i.algorithms.length, "algorithms must be a non-empty list");
    if (i.token.trim()) {
      const d = decodeJwt(i.token);
      try {
        const v = await checkToken({
          token: i.token.trim(),
          jwks: i.jwks,
          jwksUrl: i.jwksUrl,
          algs: i.algorithms,
        });
        return {
          signatureValid: true,
          algorithm: v.alg,
          kid: v.kid,
          keySource: v.keySource,
          issuer: v.payload.iss ?? null,
          subject: v.payload.sub ?? null,
          audience: v.payload.aud ?? null,
          expiresAt: v.payload.exp ? new Date(v.payload.exp * 1000).toISOString() : null,
          note: "Signature only. Pass the payload to PTL-202 for issuer, audience, expiry, nonce and role checks.",
        };
      } catch (e) {
        return {
          signatureValid: false,
          reason: e.message,
          header: d.header,
          note: "Reject this launch.",
        };
      }
    }
    const mk = () => crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }),
      a = mk(),
      b = mk(),
      now = Math.floor(Date.now() / 1000),
      claims = {
        iss: "https://platform.example",
        aud: "vtl-tool",
        sub: "u1",
        iat: now,
        exp: now + 300,
        nonce: "n1",
      },
      jwks = { keys: [publicJwk(a.publicKey, "k1")] };
    const t = (fn) => {
        try {
          fn();
          return "ACCEPTED";
        } catch (e) {
          return `REJECTED: ${e.message}`;
        }
      },
      good = signJwt(claims, a.privateKey, { kid: "k1" }),
      parts = good.split("."),
      tamperedClaims = Buffer.from(JSON.stringify({ ...claims, sub: "admin" })).toString(
        "base64url",
      );
    const unsigned = `${Buffer.from('{"alg":"none"}').toString("base64url")}.${parts[1]}.`,
      hs = `${Buffer.from(JSON.stringify({ alg: "HS256", kid: "k1" })).toString("base64url")}.${parts[1]}.${crypto.createHmac("sha256", JSON.stringify(jwks.keys[0])).update("x").digest("base64url")}`;
    const rotated = { keys: [publicJwk(a.publicKey, "k1"), publicJwk(b.publicKey, "k2")] },
      rot = signJwt(claims, b.privateKey, { kid: "k2" });
    const cases = {
      validToken: t(() => verifyJwtSignature(good, jwks)),
      tamperedPayload: t(() =>
        verifyJwtSignature(`${parts[0]}.${tamperedClaims}.${parts[2]}`, jwks),
      ),
      signedByWrongKey: t(() =>
        verifyJwtSignature(signJwt(claims, b.privateKey, { kid: "k1" }), jwks),
      ),
      algNone: t(() => verifyJwtSignature(unsigned, jwks)),
      hmacConfusion: t(() => verifyJwtSignature(hs, jwks)),
      unknownKid: t(() => verifyJwtSignature(rot, jwks)),
      afterKeyRotation: t(() => verifyJwtSignature(rot, rotated)),
      disallowedAlgorithm: t(() => verifyJwtSignature(good, jwks, { algs: ["ES256"] })),
    };
    return {
      selfTest: true,
      cases,
      allBehavioursCorrect:
        cases.validToken === "ACCEPTED" &&
        cases.afterKeyRotation === "ACCEPTED" &&
        Object.entries(cases)
          .filter(([k]) => !["validToken", "afterKeyRotation"].includes(k))
          .every(([, v]) => v.startsWith("REJECTED")),
      howToUse:
        "Paste a real id_token and either the platform JWKS JSON or its https jwksUrl. Keys are cached 10 minutes; an unknown kid triggers one refetch (at most every 30 s) to follow key rotation.",
    };
  },
});
