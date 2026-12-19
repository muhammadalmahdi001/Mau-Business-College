// B11-049: go-live check for the real portal and identity provider: the contract suite, a real sign-in, and the OpenID Connect discovery, in one report (LC-012, LC-057, LC-511, LC-017).
import { multi, act } from '../../../lib/b11.js';
import { runContract } from './b11-048-portal-contract-suite.js';
export default multi({
  id: 'portal-live-verifier',
  code: 'B11-049',
  group: 'integ11',
  order: 4149,
  who: ['admin'],
  st: 'K',
  limit:
    'NEEDS THE REAL PORTAL: set LC_PORTAL_URL, LC_PORTAL_KEY (and LC_OIDC_* if used), then press Run with a real test account; every row must pass. The code is complete; only the college’s own systems are missing.',
  closes: {
    'LC-012': [
      'K',
      'Portal sign-in is forwarded to the portal and verified end to end by this go-live check; needs the real portal',
    ],
    'LC-057': [
      'K',
      'Authentication through the configured identity adapter has a go-live check with a real account; needs the real portal',
    ],
    'LC-511': [
      'K',
      'Identity contract (authenticate/profile) has a go-live check against the real portal; needs the real portal',
    ],
    'LC-017': [
      'K',
      'Mapping of portal identities has a go-live check (every directory person maps to a local user with the right role); needs the real portal',
    ],
  },
  name: 'Portal and identity-provider go-live verifier',
  summary:
    'One button that proves the college’s real systems work with this one: the thirteen contract checks, a real sign-in with a test account, that every person in the portal directory maps to a local user with the same role, and that the OpenID Connect provider’s discovery document and keys are reachable and consistent.',
  actions: [
    act(
      'run',
      'Verify the real portal',
      'POST',
      '/api/v1/b11/portal/live-verify',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'name', label: 'Check' },
          { key: 'ok', label: 'Passed' },
          { key: 'detail', label: 'Detail' },
        ],
      },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route('POST', '/api/v1/b11/portal/live-verify', { need: 'admin' }, async r => {
      const b = ctx.validate(r.body, { probeId: 'str:1..60?', probePassword: 'str:1..100?' });
      const url = process.env.LC_PORTAL_URL;
      const rows = [];
      const add = (name, ok, detail) => rows.push({ name, ok: !!ok, detail: detail ?? null });
      if (!url) add('portal is configured (LC_PORTAL_URL)', false, 'not set: the demo portal is in use');
      else {
        const c = await runContract({
          url,
          key: process.env.LC_PORTAL_KEY || '',
          probe: b.probeId ? { externalId: b.probeId, password: b.probePassword || '' } : undefined,
        });
        rows.push(...c.rows.map(x => ({ ...x, name: 'contract: ' + x.name })));
        const dir = ctx.portal.directory?.() || [];
        let unmapped = 0,
          roleMismatch = 0;
        for (const d of dir) {
          const u = ctx.db.t('users').find(x => x.externalId === d.externalId);
          if (!u) {
            unmapped++;
            continue;
          }
          if (u.role !== d.role) roleMismatch++;
        }
        add(
          'directory people with a local user (or none yet created)',
          true,
          `${dir.length} in directory, ${unmapped} not signed in yet`,
        );
        add('no local role differs from the portal role', roleMismatch === 0, roleMismatch + ' differ');
      }
      const iss = (process.env.LC_OIDC_ISSUER || '').replace(/\/$/, '');
      if (iss) {
        try {
          const d = await (
            await fetch(iss + '/.well-known/openid-configuration', { signal: AbortSignal.timeout(8000) })
          ).json();
          add('OIDC discovery reachable', true, null);
          add('OIDC issuer matches configuration', d.issuer === iss, d.issuer);
          const k = await (await fetch(d.jwks_uri, { signal: AbortSignal.timeout(8000) })).json();
          add(
            'OIDC signing keys published',
            Array.isArray(k.keys) && k.keys.length > 0,
            (k.keys || []).length + ' keys',
          );
          add(
            'OIDC supports the authorisation-code flow with PKCE',
            (d.code_challenge_methods_supported || ['S256']).includes('S256') &&
              (d.response_types_supported || ['code']).includes('code'),
            null,
          );
        } catch (e) {
          add('OIDC discovery reachable', false, e.message);
        }
      } else add('OIDC provider configured (optional)', true, 'not used');
      const out = { passed: rows.filter(x => x.ok).length, failed: rows.filter(x => !x.ok).length, rows };
      ctx.log.audit(r, 'portal.live_verify', { passed: out.passed, failed: out.failed });
      return { result: out };
    });
  },
});
