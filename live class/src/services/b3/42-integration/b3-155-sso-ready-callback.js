// B3-155: OAuth2 authorisation-code callback (state + PKCE verified, code exchanged server-side, profile mapped to a portal identity, normal access token issued) ready for when the college provides single sign-on; inactive until LC_SSO_* variables are set.
import crypto from 'node:crypto';
export default {
  id: 'sso-ready-callback',
  order: 210.4,
  group: 'integration',
  codes: {
    'B3-155': [
      'P',
      'SSO-ready callback: authorisation-code + PKCE flow, server-side code exchange, identity mapping',
      'verified only against a local mock identity provider: no real provider tested, no id_token signature validation (relies on the userinfo endpoint over TLS)',
    ],
  },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Single sign-on readiness',
    summary:
      'Configure LC_SSO_AUTH_URL, LC_SSO_TOKEN_URL, LC_SSO_USERINFO_URL, LC_SSO_CLIENT_ID, LC_SSO_CLIENT_SECRET, LC_SSO_REDIRECT_URI, optional LC_SSO_ID_FIELD (default "sub"). Roles that require MFA (admin, auditor) cannot sign in through SSO unless LC_SSO_TRUST_MFA=1 says the provider enforces MFA. The user is sent to /api/v1/auth/sso/start; after the provider returns, the callback signs them in only if they already exist in the portal directory.',
    actions: [
      {
        id: 'status',
        label: 'Configuration status',
        method: 'GET',
        path: '/api/v1/b3/sso/status',
        fields: [],
        auto: true,
        render: { type: 'kv' },
      },
    ],
  },
  init(ctx) {
    const E = k => process.env['LC_SSO_' + k];
    const ready = () =>
      !!(E('AUTH_URL') && E('TOKEN_URL') && E('USERINFO_URL') && E('CLIENT_ID') && E('REDIRECT_URI'));
    const pending = new Map();
    const handoff = new Map(); // one-time 60s codes for the browser redirect
    const b64 = b => Buffer.from(b).toString('base64url');
    ctx.route('GET', '/api/v1/b3/sso/status', { need: 'any', roles: ['admin'] }, () => ({
      configured: ready(),
      missing:
        ['AUTH_URL', 'TOKEN_URL', 'USERINFO_URL', 'CLIENT_ID', 'REDIRECT_URI']
          .filter(k => !E(k))
          .join(', ') || 'none',
      clientSecretSet: !!E('CLIENT_SECRET'),
      idField: E('ID_FIELD') || 'sub',
      startUrl: '/api/v1/auth/sso/start',
    }));
    ctx.route('GET', '/api/v1/auth/sso/config', { public: true }, () => ({ enabled: ready() }));
    ctx.route('POST', '/api/v1/auth/sso/exchange', { public: true }, r => {
      const b = ctx.validate(r.body, { code: 'str:20..80' });
      const x = handoff.get(b.code);
      handoff.delete(b.code);
      if (!x || x.exp < Date.now()) throw new ctx.HttpError(400, 'code_invalid_or_used');
      return x.session;
    });
    ctx.route('GET', '/api/v1/auth/sso/start', { public: true }, r => {
      if (!ready()) throw new ctx.HttpError(501, 'sso_not_configured');
      const state = b64(crypto.randomBytes(18)),
        verifier = b64(crypto.randomBytes(32));
      pending.set(state, { verifier, exp: Date.now() + 600000 });
      for (const [k, v] of pending) if (v.exp < Date.now()) pending.delete(k);
      const u = new URL(E('AUTH_URL'));
      u.search = new URLSearchParams({
        response_type: 'code',
        client_id: E('CLIENT_ID'),
        redirect_uri: E('REDIRECT_URI'),
        scope: 'openid profile',
        state,
        code_challenge: b64(crypto.createHash('sha256').update(verifier).digest()),
        code_challenge_method: 'S256',
      }).toString();
      return { __raw: { status: 302, body: '', headers: { location: u.toString() } } };
    });
    ctx.route('GET', '/api/v1/auth/sso/callback', { public: true }, async r => {
      if (!ready()) throw new ctx.HttpError(501, 'sso_not_configured');
      const p = pending.get(r.query.state);
      pending.delete(r.query.state);
      if (!p || p.exp < Date.now() || !r.query.code) {
        ctx.bus.emit('auth.failed', { ip: r.ip, path: r.path });
        throw new ctx.HttpError(400, 'sso_state_invalid');
      }
      let ext;
      try {
        const tr = await fetch(E('TOKEN_URL'), {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'authorization_code',
            code: String(r.query.code),
            redirect_uri: E('REDIRECT_URI'),
            client_id: E('CLIENT_ID'),
            ...(E('CLIENT_SECRET') ? { client_secret: E('CLIENT_SECRET') } : {}),
            code_verifier: p.verifier,
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (!tr.ok) throw new Error('token_' + tr.status);
        const tok = await tr.json();
        if (!tok.access_token) throw new Error('no_access_token');
        const ur = await fetch(E('USERINFO_URL'), {
          headers: { authorization: 'Bearer ' + tok.access_token },
          signal: AbortSignal.timeout(8000),
        });
        if (!ur.ok) throw new Error('userinfo_' + ur.status);
        ext = (await ur.json())[E('ID_FIELD') || 'sub'];
      } catch (e) {
        ctx.audit.append({
          type: 'auth.sso_failed',
          actorId: 'anonymous',
          payload: { error: String(e.message).slice(0, 80) },
        });
        throw new ctx.HttpError(502, 'sso_provider_error');
      }
      const prof = ext && ctx.portal.profile(String(ext));
      if (!prof) {
        ctx.audit.append({ type: 'auth.sso_unknown_identity', actorId: 'anonymous', payload: {} });
        throw new ctx.HttpError(403, 'not_in_directory');
      }
      const user = ctx.identity.resolve(prof);
      if ((ctx.sysconf.mfaRequiredRoles || []).includes(user.role) && E('TRUST_MFA') !== '1')
        throw new ctx.HttpError(403, 'mfa_roles_must_use_password_login');
      ctx.audit.append({
        type: 'auth.login',
        actorId: user.id,
        actorRole: user.role,
        correlationId: r.correlationId,
        payload: { via: 'sso' },
      });
      const session = {
        token: ctx.auth.issue(user),
        user: ctx.identity.publicView(user),
        expiresInSec: ctx.cfg.tokenTtlSec,
      };
      // API clients get JSON; a browser is sent on to the app (the token never appears in the address)
      if (!String(r.headers?.accept || '').includes('text/html')) return session;
      for (const [k, v] of handoff) if (v.exp < Date.now()) handoff.delete(k);
      if (handoff.size >= 1000) throw new ctx.HttpError(429, 'too_many_pending_sso');
      const ot = b64(crypto.randomBytes(24));
      handoff.set(ot, { session, exp: Date.now() + 60000 });
      return { __raw: { status: 302, body: '', headers: { location: '/sso-complete.html#sso.' + ot } } };
    });
  },
};
