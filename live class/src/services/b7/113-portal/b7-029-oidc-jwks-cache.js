// B7-029: fetches the identity provider’s discovery document and signing keys, caches them by their own cache headers and re-fetches once when an unknown key id appears.
import { svc, get, act, kv, b7t } from '../../../lib/b7.js';
const ALLOWED = u => {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || ['127.0.0.1', 'localhost'].includes(x.hostname);
  } catch {
    return false;
  }
};
export default svc({
  id: 'oidc-jwks-cache',
  code: 'B7-029',
  group: 'portal7',
  order: 836,
  who: ['admin'],
  st: 'K',
  name: 'OIDC discovery and signing-key cache: provider keys fetched, cached and refreshed on key rotation',
  limit:
    'TEST WITH A REAL PROVIDER: set LC_SSO_ISSUER to the provider’s issuer URL, run “Refresh now”, then sign in once. The cache logic is tested against a local fake provider.',
  summary:
    'From LC_SSO_ISSUER the discovery document (/.well-known/openid-configuration) is read, then its jwks_uri. Keys are cached for the shorter of the response max-age and one hour. A token signed with an unknown key id triggers one refresh (at most once a minute). Only https issuers are accepted (loopback allowed for tests).',
  actions: [
    get('Cache state', '/api/v1/b7/portal/jwks', kv(), { auto: true }),
    act('refresh', 'Refresh now', 'POST', '/api/v1/b7/portal/jwks/refresh', kv(), { who: ['admin'] }),
  ],
  init(ctx) {
    const st = {
      issuer: null,
      jwksUri: null,
      keys: [],
      fetchedAt: 0,
      expiresAt: 0,
      lastError: null,
      refreshes: 0,
    };
    let lastForced = 0;
    const getJson = async u => {
      if (!ALLOWED(u)) throw new Error('issuer_must_be_https');
      const res = await fetch(u, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error('http_' + res.status);
      const cc = /max-age=(\d+)/.exec(res.headers.get('cache-control') || '');
      return { j: await res.json(), maxAge: cc ? +cc[1] : 3600 };
    };
    const refresh = async (issuer = process.env.LC_SSO_ISSUER) => {
      if (!issuer) throw new Error('LC_SSO_ISSUER_not_set');
      try {
        const d = await getJson(issuer.replace(/\/$/, '') + '/.well-known/openid-configuration');
        if (d.j.issuer && d.j.issuer.replace(/\/$/, '') !== issuer.replace(/\/$/, ''))
          throw new Error('issuer_mismatch');
        const k = await getJson(d.j.jwks_uri);
        st.issuer = issuer;
        st.jwksUri = d.j.jwks_uri;
        st.keys = (k.j.keys || []).filter(x => x.kty && x.kid);
        st.fetchedAt = Date.now();
        st.expiresAt = Date.now() + Math.min(3600, d.maxAge, k.maxAge) * 1000;
        st.lastError = null;
        st.refreshes++;
        return st;
      } catch (e) {
        st.lastError = String(e.message);
        throw e;
      }
    };
    ctx.b7 = ctx.b7 || {};
    ctx.b7.jwks = async (kid, issuer) => {
      if (Date.now() > st.expiresAt) await refresh(issuer).catch(() => {});
      let k = st.keys.find(x => x.kid === kid);
      if (!k && Date.now() - lastForced > 60000) {
        lastForced = Date.now();
        await refresh(issuer).catch(() => {});
        k = st.keys.find(x => x.kid === kid);
      }
      return k || null;
    };
    ctx.b7.jwksRefresh = refresh;
    const view = () => ({
      issuer: st.issuer,
      jwksUri: st.jwksUri,
      keyIds: st.keys.map(k => k.kid),
      fetchedAt: st.fetchedAt || null,
      expiresAt: st.expiresAt || null,
      lastError: st.lastError,
      refreshes: st.refreshes,
      configured: !!process.env.LC_SSO_ISSUER,
    });
    ctx.route('GET', '/api/v1/b7/portal/jwks', { need: 'admin' }, () => view());
    ctx.route('POST', '/api/v1/b7/portal/jwks/refresh', { need: 'admin' }, async r => {
      try {
        await refresh(r.body?.issuer);
      } catch (e) {
        throw new ctx.HttpError(502, 'jwks_refresh_failed', { reason: String(e.message) });
      }
      ctx.log.audit(r, 'b7.jwks.refreshed', { keys: st.keys.length });
      return view();
    });
  },
});
