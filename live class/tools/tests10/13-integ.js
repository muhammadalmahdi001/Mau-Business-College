// Tests for B10-025 (OpenID Connect sign-in) against a local stand-in identity provider with a real RSA key set.
import http from 'node:http';
import crypto from 'node:crypto';
import { verifyIdToken } from '../../src/services/b10/413-integration/b10-025-oidc-login.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm } = W;
  const b64 = o =>
    Buffer.from(typeof o === 'string' || Buffer.isBuffer(o) ? o : JSON.stringify(o)).toString('base64url');
  const kp = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }),
    kp2 = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }),
    ec = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const jwkOf = (k, kid, extra = {}) => ({
    ...k.publicKey.export({ format: 'jwk' }),
    kid,
    use: 'sig',
    ...extra,
  });
  let keys = [jwkOf(kp, 'k1')];
  const sign = (claims, { key = kp.privateKey, kid = 'k1', alg = 'RS256' } = {}) => {
    const h = b64({ alg, typ: 'JWT', kid }),
      p = b64(claims),
      d = Buffer.from(h + '.' + p);
    const sig =
      alg === 'none'
        ? Buffer.alloc(0)
        : alg === 'ES256'
          ? crypto.sign('SHA256', d, { key, dsaEncoding: 'ieee-p1363' })
          : crypto.sign('RSA-SHA256', d, key);
    return h + '.' + p + '.' + sig.toString('base64url');
  };
  let issuer,
    nextToken = null,
    tokenCalls = [];
  const idp = http
    .createServer((q, res) => {
      const ch = [];
      q.on('data', c => ch.push(c));
      q.on('end', () => {
        const j = (o, st = 200) => {
          res.writeHead(st, { 'content-type': 'application/json' });
          res.end(JSON.stringify(o));
        };
        if (q.url === '/.well-known/openid-configuration')
          return j({
            issuer,
            authorization_endpoint: issuer + '/authorize',
            token_endpoint: issuer + '/token',
            jwks_uri: issuer + '/jwks',
          });
        if (q.url === '/jwks') return j({ keys });
        if (q.url === '/token') {
          tokenCalls.push(new URLSearchParams(Buffer.concat(ch).toString()));
          return nextToken
            ? j({ id_token: nextToken, access_token: 'a', token_type: 'Bearer' })
            : j({ error: 'invalid_grant' }, 400);
        }
        res.writeHead(404);
        res.end();
      });
    })
    .listen(0);
  await new Promise(o => idp.on('listening', o));
  issuer = 'http://127.0.0.1:' + idp.address().port;
  const now = Math.floor(Date.now() / 1000),
    base = { iss: null, aud: 'lc-client', sub: 'ST005', exp: now + 600, iat: now, nonce: 'n1' };
  const claims = o => ({ ...base, iss: issuer, ...o });
  // pure validation
  const V = (tok, o = {}) => {
    try {
      return { v: verifyIdToken(tok, { jwks: { keys }, issuer, clientId: 'lc-client', nonce: 'n1', ...o }) };
    } catch (e) {
      return { e: e.message };
    }
  };
  ok(V(sign(claims({}))).v?.sub === 'ST005', 'B10-025 a correct RS256 token is accepted');
  ok(
    V(sign(claims({ nonce: 'other' }))).e === 'bad_nonce' &&
      V(sign(claims({ nonce: undefined }))).e === 'bad_nonce',
    'B10-025 wrong or missing nonce refused',
  );
  ok(
    V(sign(claims({ aud: 'someone-else' }))).e === 'bad_audience' &&
      V(sign(claims({ aud: ['lc-client', 'x'] }))).e === 'bad_audience' &&
      V(sign(claims({ aud: ['lc-client', 'x'], azp: 'lc-client' }))).v,
    'B10-025 audience must match; multiple audiences need azp',
  );
  ok(V(sign(claims({ iss: 'http://evil' }))).e === 'bad_issuer', 'B10-025 wrong issuer refused');
  ok(
    V(sign(claims({ exp: now - 3600 }))).e === 'token_expired' &&
      V(sign(claims({ nbf: now + 3600 }))).e === 'token_not_yet_valid' &&
      V(sign(claims({ iat: now + 3600 }))).e === 'token_from_the_future',
    'B10-025 time claims enforced',
  );
  ok(
    V(sign(claims({}), { key: kp2.privateKey })).e === 'bad_signature',
    'B10-025 a token signed by another key is refused',
  );
  ok(
    V(sign(claims({}), { alg: 'none' }) + 'AAAA').e === 'alg_not_allowed' &&
      V(sign(claims({}), { alg: 'none' }).replace(/\.[^.]*$/, '.')).e === 'malformed_token',
    'B10-025 alg "none" refused',
  );
  ok(
    V(sign(claims({}), { kid: 'zzz' })).e === 'unknown_key' && V('abc').e === 'malformed_token',
    'B10-025 unknown key id and garbage are refused',
  );
  const ecJwk = jwkOf(ec, 'e1');
  ok(
    V(sign(claims({}), { key: ec.privateKey, kid: 'e1', alg: 'ES256' }), { jwks: { keys: [ecJwk] } }).v
      ?.sub === 'ST005',
    'B10-025 ES256 tokens are accepted',
  );
  ok(
    V(sign(claims({}), { key: kp.privateKey, kid: 'e1', alg: 'RS256' }), { jwks: { keys: [ecJwk] } }).e ===
      'unknown_key',
    'B10-025 an RS256 token cannot be checked with an EC key (no algorithm confusion)',
  );
  // service
  for (const k of ['LC_OIDC_ISSUER', 'LC_OIDC_CLIENT_ID', 'LC_OIDC_CLIENT_SECRET', 'LC_OIDC_REDIRECT_URI'])
    delete process.env[k];
  ok(
    (await call(null, 'GET', '/api/v1/auth/oidc/config')).j.enabled === false &&
      (await call(null, 'GET', '/api/v1/auth/oidc/start')).s === 501,
    'B10-025 not configured: login page shows nothing and start is 501',
  );
  let st = (await call(adm.token, 'GET', '/api/v1/b10/integ/oidc/status')).j.result;
  ok(
    st.configured === false &&
      st.missing.includes('LC_OIDC_ISSUER') &&
      st.missing.includes('LC_OIDC_CLIENT_SECRET'),
    'B10-025 admin status lists the missing settings, including the client secret',
  );
  delete process.env.LC_OIDC_CLIENT_SECRET;
  ok(
    (await call(null, 'GET', '/api/v1/auth/oidc/config')).j.enabled === false &&
      (await call(null, 'GET', '/api/v1/auth/oidc/start')).s === 501,
    'B10-025 SSO is not advertised when client authentication is missing',
  );
  process.env.LC_OIDC_CLIENT_SECRET = 'sec';
  Object.assign(process.env, {
    LC_OIDC_ISSUER: issuer + '/',
    LC_OIDC_CLIENT_ID: 'lc-client',
    LC_OIDC_CLIENT_SECRET: 'sec',
    LC_OIDC_REDIRECT_URI: t.base + '/api/v1/auth/oidc/callback',
  });
  delete process.env.LC_OIDC_TRUST_MFA;
  ok(
    (await call(null, 'GET', '/api/v1/auth/oidc/config')).j.enabled === true,
    'B10-025 configured: login page offers the college sign-in',
  );
  st = (await call(adm.token, 'GET', '/api/v1/b10/integ/oidc/status')).j.result;
  ok(
    st.configured && st.clientSecretSet && st.provider?.keys === 1 && st.provider.token,
    'B10-025 status reaches the provider and sees its keys: ' + JSON.stringify(st.provider),
  );
  ok(
    (
      await call(
        t.tokenOf?.('ST001') || (await t.login('ST001')).token,
        'GET',
        '/api/v1/b10/integ/oidc/status',
      )
    ).s === 403,
    'B10-025 status is admin-only',
  );
  const get = async (p, o = {}) => fetch(t.base + p, { redirect: 'manual', ...o });
  const start = async () => {
    const r = await get('/api/v1/auth/oidc/start');
    const u = new URL(r.headers.get('location'));
    return { r, u, q: Object.fromEntries(u.searchParams) };
  };
  const s1 = await start();
  ok(
    s1.r.status === 302 &&
      s1.u.origin + s1.u.pathname === issuer + '/authorize' &&
      s1.q.response_type === 'code' &&
      s1.q.client_id === 'lc-client' &&
      s1.q.code_challenge_method === 'S256' &&
      s1.q.code_challenge?.length === 43 &&
      s1.q.state &&
      s1.q.nonce &&
      s1.q.redirect_uri === process.env.LC_OIDC_REDIRECT_URI &&
      /openid/.test(s1.q.scope),
    'B10-025 start redirects to the provider with PKCE, state and nonce',
  );
  const cb = async (q, code = 'authcode-1') =>
    get(`/api/v1/auth/oidc/callback?code=${code}&state=${q.state}`);
  nextToken = sign(claims({ nonce: s1.q.nonce }));
  const c1 = await cb(s1.q);
  const loc = c1.headers.get('location') || '';
  ok(
    c1.status === 302 && /^\/sso-complete\.html#[\w-]{20,}$/.test(loc) && !loc.includes('token'),
    'B10-025 success redirects to the completion page with only a one-time code in the fragment: ' + loc,
  );
  const tk = tokenCalls.at(-1);
  ok(
    tk.get('grant_type') === 'authorization_code' &&
      tk.get('code') === 'authcode-1' &&
      tk.get('client_secret') === 'sec' &&
      crypto.createHash('sha256').update(tk.get('code_verifier')).digest('base64url') === s1.q.code_challenge,
    'B10-025 the code exchange sends the PKCE verifier matching the challenge',
  );
  const code = loc.split('#')[1];
  const ex = await call(null, 'POST', '/api/v1/auth/oidc/exchange', { code });
  ok(
    ex.s === 200 && ex.j.token && ex.j.user?.role === 'student',
    'B10-025 the one-time code yields a session',
  );
  const me = await call(ex.j.token, 'GET', '/api/v1/auth/me');
  ok(
    me.s === 200 && me.j.user.externalId === 'ST005',
    'B10-025 the session is for the person named by the provider',
  );
  ok(
    (await call(null, 'POST', '/api/v1/auth/oidc/exchange', { code })).s === 400,
    'B10-025 the one-time code cannot be used twice',
  );
  ok((await cb(s1.q)).status === 400, 'B10-025 a state value cannot be replayed');
  const fails = async (tok, why, st = 400) => {
    const s = await start();
    nextToken = typeof tok === 'function' ? tok(s.q) : tok;
    const r = await cb(s.q);
    return r.status === st;
  };
  ok(
    (await fails(q => sign(claims({ nonce: 'wrong' })), 'nonce')) &&
      (await fails(q => sign(claims({ nonce: q.nonce, aud: 'x' })), 'aud')) &&
      (await fails(q => sign(claims({ nonce: q.nonce, exp: now - 9999 })), 'exp')) &&
      (await fails(q => sign(claims({ nonce: q.nonce }), { key: kp2.privateKey }), 'sig')) &&
      (await fails(q => sign(claims({ nonce: q.nonce }), { alg: 'none' }), 'none')),
    'B10-025 bad nonce, audience, expiry, signature and alg none are all refused at the callback',
  );
  nextToken = null;
  {
    const s = await start();
    ok((await cb(s.q)).status === 400, 'B10-025 a provider that rejects the code is refused');
  }
  ok(
    await fails(q => sign(claims({ nonce: q.nonce, sub: 'NOBODY99' })), 'unknown', 403),
    'B10-025 someone not in the college directory is refused with 403',
  );
  ok(
    await fails(q => sign(claims({ nonce: q.nonce, sub: 'ADM001' })), 'mfa', 403),
    'B10-025 an administrator is refused unless the provider is declared to enforce a second factor',
  );
  process.env.LC_OIDC_TRUST_MFA = '1';
  {
    const s = await start();
    nextToken = sign(claims({ nonce: s.q.nonce, sub: 'ADM001' }));
    const r = await cb(s.q);
    ok(
      r.status === 302,
      'B10-025 with LC_OIDC_TRUST_MFA=1 the administrator may sign in through the provider',
    );
  }
  delete process.env.LC_OIDC_TRUST_MFA;
  keys = [jwkOf(kp, 'k1'), jwkOf(kp2, 'k2')];
  {
    const s = await start();
    nextToken = sign(claims({ nonce: s.q.nonce }), { key: kp2.privateKey, kid: 'k2' });
    ok(
      (await cb(s.q)).status === 302,
      'B10-025 a newly published signing key is picked up by refreshing the key set once',
    );
  }
  ok(
    (await call(null, 'POST', '/api/v1/auth/oidc/exchange', { code: 'x'.repeat(30) })).s === 400,
    'B10-025 an invented one-time code is refused',
  );
  const led = (await import('node:fs')).readFileSync(ctx.audit.file, 'utf8');
  ok(
    led.includes('auth.oidc_login') &&
      led.includes('auth.oidc_failed') &&
      led.includes('auth.oidc_unknown_identity'),
    'B10-025 successes and failures are in the ledger',
  );
  idp.close();
  for (const k of ['LC_OIDC_ISSUER', 'LC_OIDC_CLIENT_ID', 'LC_OIDC_CLIENT_SECRET', 'LC_OIDC_REDIRECT_URI'])
    delete process.env[k];
}
