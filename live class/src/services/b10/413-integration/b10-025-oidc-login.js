// B10-025: sign-in with the college's identity provider (OpenID Connect, authorisation code + PKCE) with full ID-token validation: signature from the provider's published keys, issuer, audience, expiry and nonce (LC-012, LC-057, LC-511).
import crypto from 'node:crypto';
import { multi, sget } from '../../../lib/b10.js';
const b64 = b => Buffer.from(b).toString('base64url');
export const oidcEnv = (e = process.env) => ({
  issuer: (e.LC_OIDC_ISSUER || '').replace(/\/$/, ''),
  clientId: e.LC_OIDC_CLIENT_ID || '',
  clientSecret: e.LC_OIDC_CLIENT_SECRET || '',
  redirectUri: e.LC_OIDC_REDIRECT_URI || '',
  idClaim: e.LC_OIDC_ID_CLAIM || 'sub',
  scope: e.LC_OIDC_SCOPE || 'openid profile email',
  trustMfa: e.LC_OIDC_TRUST_MFA === '1',
});
export const verifyIdToken = (
  token,
  { jwks, issuer, clientId, nonce, now = Math.floor(Date.now() / 1000), skew = 60 },
) => {
  const [h, p, s] = String(token || '').split('.');
  if (!s) throw new Error('malformed_token');
  let hd, pl;
  try {
    hd = JSON.parse(Buffer.from(h, 'base64url'));
    pl = JSON.parse(Buffer.from(p, 'base64url'));
  } catch {
    throw new Error('malformed_token');
  }
  if (!['RS256', 'ES256'].includes(hd.alg)) throw new Error('alg_not_allowed');
  const jwk = (jwks.keys || []).find(
    k =>
      (!hd.kid || k.kid === hd.kid) &&
      (!k.use || k.use === 'sig') &&
      (hd.alg === 'RS256' ? k.kty === 'RSA' : k.kty === 'EC'),
  );
  if (!jwk) {
    const e = new Error('unknown_key');
    e.code = 'unknown_key';
    throw e;
  }
  const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
  const okSig = crypto.verify(
    hd.alg === 'RS256' ? 'RSA-SHA256' : 'SHA256',
    Buffer.from(h + '.' + p),
    hd.alg === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key,
    Buffer.from(s, 'base64url'),
  );
  if (!okSig) throw new Error('bad_signature');
  if (pl.iss !== issuer) throw new Error('bad_issuer');
  const aud = [].concat(pl.aud || []);
  if (!aud.includes(clientId) || (aud.length > 1 && pl.azp !== clientId)) throw new Error('bad_audience');
  if (!(pl.exp > now - skew)) throw new Error('token_expired');
  if (pl.nbf && pl.nbf > now + skew) throw new Error('token_not_yet_valid');
  if (pl.iat && pl.iat > now + skew) throw new Error('token_from_the_future');
  if (!pl.nonce || pl.nonce !== nonce) throw new Error('bad_nonce');
  return pl;
};
export default multi({
  id: 'oidc-login',
  code: 'B10-025',
  group: 'integration10',
  order: 4025,
  who: ['admin'],
  st: 'B',
  limit: undefined,
  closes: {
    'LC-012': [
      'P',
      'Portal sign-in through OpenID Connect with full ID-token validation, proved against a local identity provider; a real college identity provider has not been connected',
    ],
    'LC-057': [
      'P',
      'Authentication through the configured identity provider with signature, issuer, audience, expiry and nonce checks; tested against a stand-in provider',
    ],
    'LC-511': [
      'P',
      'Identity contract: standard OpenID Connect; the claim that holds the college ID is configurable',
    ],
  },
  name: 'Single sign-on: OpenID Connect login with complete ID-token validation and a no-token-in-URL hand-off',
  summary:
    "When LC_OIDC_* settings exist the login page offers “Sign in with your college account”. The server discovers the provider's endpoints, starts an authorisation-code flow with PKCE, a random state and a nonce, exchanges the returned code, then validates the ID token completely: RS256 or ES256 signature against the provider's published keys (refreshed once when a new key id appears), issuer, audience (and authorised party), expiry, not-before, issue time and nonce. The configured claim (default “sub”) is looked up in the college directory; unknown people are refused and staff roles that require a second factor are refused unless the provider is declared to enforce it. The token is handed to the browser through a one-time 60-second code, never in a URL.",
  actions: [
    sget(
      'Status',
      '/api/v1/b10/integ/oidc/status',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const pending = new Map(),
      codes = new Map();
    let disc = null,
      jwks = null,
      jwksAt = 0;
    const sweep = () => {
      const n = Date.now();
      for (const [k, v] of pending) if (v.exp < n) pending.delete(k);
      for (const [k, v] of codes) if (v.exp < n) codes.delete(k);
    };
    const ready = () => {
      const e = oidcEnv();
      return !!(e.issuer && e.clientId && e.clientSecret && e.redirectUri);
    };
    const discover = async () => {
      if (disc && Date.now() - disc.at < 3600000) return disc.v;
      const e = oidcEnv();
      const res = await fetch(e.issuer + '/.well-known/openid-configuration', {
        signal: AbortSignal.timeout(8000),
      });
      if (!res.ok) throw new Error('discovery_failed');
      const v = await res.json();
      if (v.issuer !== e.issuer) throw new Error('discovery_issuer_mismatch');
      disc = { v, at: Date.now() };
      return v;
    };
    const keys = async force => {
      if (!force && jwks && Date.now() - jwksAt < 600000) return jwks;
      const d = await discover();
      const res = await fetch(d.jwks_uri, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error('jwks_failed');
      jwks = await res.json();
      jwksAt = Date.now();
      return jwks;
    };
    ctx.route('GET', '/api/v1/auth/oidc/config', { public: true }, () => ({ enabled: ready() }));
    ctx.route('GET', '/api/v1/b10/integ/oidc/status', { need: 'admin' }, async () => {
      const e = oidcEnv();
      const missing = [
        ['LC_OIDC_ISSUER', e.issuer],
        ['LC_OIDC_CLIENT_ID', e.clientId],
        ['LC_OIDC_CLIENT_SECRET', e.clientSecret],
        ['LC_OIDC_REDIRECT_URI', e.redirectUri],
      ]
        .filter(x => !x[1])
        .map(x => x[0]);
      let reachable = null;
      if (!missing.length) {
        try {
          const d = await discover();
          await keys(true);
          reachable = {
            authorization: !!d.authorization_endpoint,
            token: !!d.token_endpoint,
            keys: jwks.keys.length,
          };
        } catch (err) {
          reachable = { error: err.message };
        }
      }
      return {
        result: {
          configured: !missing.length,
          missing,
          idClaim: e.idClaim,
          clientSecretSet: !!e.clientSecret,
          trustMfa: e.trustMfa,
          provider: reachable,
        },
      };
    });
    ctx.route('GET', '/api/v1/auth/oidc/start', { public: true }, async () => {
      if (!ready()) throw new ctx.HttpError(501, 'oidc_not_configured');
      sweep();
      const e = oidcEnv();
      let d;
      try {
        d = await discover();
      } catch (err) {
        throw new ctx.HttpError(502, err.message);
      }
      const state = b64(crypto.randomBytes(18)),
        nonce = b64(crypto.randomBytes(18)),
        verifier = b64(crypto.randomBytes(32));
      pending.set(state, { nonce, verifier, exp: Date.now() + 600000 });
      const u = new URL(d.authorization_endpoint);
      u.search = new URLSearchParams({
        response_type: 'code',
        client_id: e.clientId,
        redirect_uri: e.redirectUri,
        scope: e.scope,
        state,
        nonce,
        code_challenge: b64(crypto.createHash('sha256').update(verifier).digest()),
        code_challenge_method: 'S256',
      }).toString();
      return { __raw: { status: 302, body: '', headers: { location: u.toString() } } };
    });
    ctx.route('GET', '/api/v1/auth/oidc/callback', { public: true }, async r => {
      if (!ready()) throw new ctx.HttpError(501, 'oidc_not_configured');
      const e = oidcEnv();
      const p = pending.get(r.query.state);
      pending.delete(r.query.state);
      const fail = (why, st = 400) => {
        ctx.bus.emit('auth.failed', { ip: r.ip, path: r.path });
        ctx.audit.append({ type: 'auth.oidc_failed', actorId: 'anonymous', payload: { why } });
        throw new ctx.HttpError(st, 'oidc_' + why);
      };
      if (!p || p.exp < Date.now() || !r.query.code) fail('state_invalid');
      let claims;
      try {
        const d = await discover();
        const tr = await fetch(d.token_endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            code: String(r.query.code),
            redirect_uri: e.redirectUri,
            client_id: e.clientId,
            ...(e.clientSecret ? { client_secret: e.clientSecret } : {}),
            code_verifier: p.verifier,
          }),
          signal: AbortSignal.timeout(8000),
        });
        const tj = await tr.json().catch(() => ({}));
        if (!tr.ok || !tj.id_token) fail('code_exchange_failed');
        const opts = { issuer: e.issuer, clientId: e.clientId, nonce: p.nonce };
        try {
          claims = verifyIdToken(tj.id_token, { ...opts, jwks: await keys(false) });
        } catch (err) {
          if (err.code !== 'unknown_key') throw err;
          claims = verifyIdToken(tj.id_token, { ...opts, jwks: await keys(true) });
        }
      } catch (err) {
        if (err.status) throw err;
        fail('token_invalid:' + err.message);
      }
      const ext = claims[e.idClaim];
      const prof = ext && ctx.portal.profile(String(ext));
      if (!prof) {
        ctx.audit.append({ type: 'auth.oidc_unknown_identity', actorId: 'anonymous', payload: {} });
        throw new ctx.HttpError(403, 'not_in_directory');
      }
      const user = ctx.identity.resolve(prof);
      if ((ctx.sysconf.mfaRequiredRoles || []).includes(user.role) && !e.trustMfa)
        throw new ctx.HttpError(403, 'mfa_roles_must_use_password_login');
      const ot = b64(crypto.randomBytes(24));
      codes.set(ot, {
        token: ctx.auth.issue(user),
        user: ctx.identity.publicView(user),
        exp: Date.now() + 60000,
      });
      ctx.audit.append({
        type: 'auth.oidc_login',
        actorId: user.id,
        actorRole: user.role,
        payload: { iss: e.issuer },
      });
      return { __raw: { status: 302, body: '', headers: { location: '/sso-complete.html#' + ot } } };
    });
    ctx.route('POST', '/api/v1/auth/oidc/exchange', { public: true }, r => {
      const b = ctx.validate(r.body, { code: 'str:20..80' });
      const x = codes.get(b.code);
      codes.delete(b.code);
      if (!x || x.exp < Date.now()) throw new ctx.HttpError(400, 'code_invalid_or_used');
      return { token: x.token, user: x.user, expiresInSec: ctx.cfg.tokenTtlSec };
    });
  },
});
