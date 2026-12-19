// B6-074: verifies an OpenID Connect ID token offline: RS256 or ES256 signature against a JWKS you provide, issuer, audience, expiry, not-before and nonce.
import crypto from 'node:crypto';
import { svc, act, kv, F } from '../../../lib/b6.js';
const b64 = s => Buffer.from(s, 'base64url');
export const verifyIdToken = (token, jwks, { iss, aud, nonce, now = Date.now(), skewSec = 60 }) => {
  const p = String(token).split('.');
  if (p.length !== 3) return { ok: false, reason: 'malformed' };
  let h, c;
  try {
    h = JSON.parse(b64(p[0]));
    c = JSON.parse(b64(p[1]));
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  if (!['RS256', 'ES256'].includes(h.alg)) return { ok: false, reason: 'alg_not_allowed', alg: h.alg };
  const jwk =
    (jwks.keys || []).find(k => k.kid === h.kid && (!k.alg || k.alg === h.alg)) ||
    ((jwks.keys || []).length === 1 && !h.kid ? jwks.keys[0] : null);
  if (!jwk) return { ok: false, reason: 'unknown_key' };
  let valid = false;
  try {
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    valid = crypto.verify(
      'sha256',
      Buffer.from(p[0] + '.' + p[1]),
      h.alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key,
      b64(p[2]),
    );
  } catch {
    return { ok: false, reason: 'bad_key' };
  }
  if (!valid) return { ok: false, reason: 'bad_signature' };
  const t = Math.floor(now / 1000);
  if (iss && c.iss !== iss) return { ok: false, reason: 'wrong_issuer' };
  if (aud && ![].concat(c.aud).includes(aud)) return { ok: false, reason: 'wrong_audience' };
  if (!c.exp || c.exp + skewSec < t) return { ok: false, reason: 'expired' };
  if (c.nbf && c.nbf - skewSec > t) return { ok: false, reason: 'not_yet_valid' };
  if (nonce && c.nonce !== nonce) return { ok: false, reason: 'nonce_mismatch' };
  return { ok: true, claims: c };
};
export default svc({
  id: 'oidc-id-token-verifier',
  code: 'B6-074',
  group: 'portal6',
  order: 722,
  who: ['admin'],
  st: 'P',
  name: 'OIDC ID-token verifier: signature and claim checks against a supplied key set',
  closes: {
    'LC-057': [
      'P',
      'ID-token verification and claim mapping are in place; the browser redirect flow needs a real identity provider',
    ],
    'LC-017': [
      'P',
      'Portal identities can be verified and mapped; a live provider must be connected and tested',
    ],
  },
  limit:
    'Verification is complete and tested with generated keys. The login redirect, code exchange and JWKS download from the college’s identity provider are not built (no provider to test against); paste the provider’s JWKS here.',
  summary:
    'Save the issuer, client id and the provider’s JWKS JSON. “Verify” checks a token (signature RS256/ES256, issuer, audience, expiry with 60 s skew, not-before, nonce) and, when it passes, shows the identity from the claim mapper (B6-073).',
  actions: [
    act('set', 'Save provider', 'PUT', '/api/v1/b6/sso/provider', kv(), {
      fields: [
        F.text('issuer', 'Issuer', { optional: false }),
        F.text('clientId', 'Client id (audience)', { optional: false }),
        F.text('jwks', 'JWKS JSON', { optional: false }),
      ],
    }),
    act('verify', 'Verify a token', 'POST', '/api/v1/b6/sso/verify', kv(), {
      fields: [F.text('token', 'ID token', { optional: false }), F.text('nonce', 'Expected nonce')],
    }),
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('sso-provider', { issuer: '', clientId: '', jwks: { keys: [] } });
    ctx.verifyIdToken = (t, nonce) =>
      verifyIdToken(t, cfg.get().jwks, { iss: cfg.get().issuer, aud: cfg.get().clientId, nonce });
    ctx.route('PUT', '/api/v1/b6/sso/provider', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { issuer: 'str:8..200', clientId: 'str:1..200', jwks: 'str:10..20000' });
      let j;
      try {
        j = JSON.parse(b.jwks);
      } catch {
        throw new ctx.HttpError(400, 'jwks_must_be_json');
      }
      if (!Array.isArray(j.keys) || !j.keys.length) throw new ctx.HttpError(400, 'jwks_needs_keys');
      cfg.set({ issuer: b.issuer, clientId: b.clientId, jwks: j });
      ctx.log.audit(r, 'b6.sso.provider', { issuer: b.issuer, keys: j.keys.length });
      return { keys: j.keys.length };
    });
    ctx.route('POST', '/api/v1/b6/sso/verify', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { token: 'str:20..8000', nonce: 'str:0..200?' });
      const v = ctx.verifyIdToken(b.token, b.nonce || undefined);
      return v.ok ? { ok: true, identity: ctx.ssoMap?.(v.claims), exp: v.claims.exp } : v;
    });
  },
});
