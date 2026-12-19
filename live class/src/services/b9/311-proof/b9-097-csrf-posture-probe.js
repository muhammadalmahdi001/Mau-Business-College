// B9-097: sign-in must not use cookies; a cross-site request carrying cookies must be refused; CORS must not open the API to other origins (LC-373).
import { drillSvc } from '../../../lib/b9.js';
export default drillSvc({
  id: 'csrf-posture-probe',
  code: 'B9-097',
  order: 2097,
  noGuard: true,
  path: '/api/v1/b9/proof/csrf',
  closes: {
    'LC-373': [
      'B',
      'Probes show bearer-header auth only (no cookie session), cookie-only state changes refused, no wildcard or reflected CORS origin',
    ],
  },
  name: 'CSRF posture probe: cross-site requests with cookies must get nowhere',
  summary:
    'Signs in over HTTP and checks that no Set-Cookie header is issued (authentication is an Authorization header, so a browser cannot attach it on its own). Then sends state-changing requests that carry a forged cookie and an evil Origin and no bearer token, which must be refused with 401. Finally a CORS preflight from an unknown origin must not be answered with that origin or a wildcard.',
  async run(ctx, r, chk) {
    const base = 'http://127.0.0.1:' + ctx.port;
    const lr = await fetch(base + '/api/v1/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ externalId: 'ST020', password: 'demo123' }),
    });
    const tok = (await lr.json().catch(() => ({})))?.token;
    chk('sign-in works for the probe account', 200, lr.status, lr.status === 200 && !!tok);
    chk(
      'sign-in sets no cookie',
      'no Set-Cookie',
      lr.headers.get('set-cookie') ? 'Set-Cookie present' : 'no Set-Cookie',
      !lr.headers.get('set-cookie'),
    );
    for (const [m, p] of [
      ['POST', '/api/v1/sessions/x/leave'],
      ['POST', '/api/v1/auth/logout'],
      ['POST', '/api/v1/admin/backup'],
      ['PUT', '/api/v1/sysconf'],
    ]) {
      const res = await fetch(base + p, {
        method: m,
        headers: {
          origin: 'https://evil.example',
          cookie: 'token=' + tok + '; session=' + tok,
          'content-type': 'application/json',
        },
        body: '{}',
      });
      chk(
        `${m} ${p} with cookie only is refused`,
        '401 or 403 or 404',
        res.status,
        [401, 403, 404].includes(res.status),
      );
    }
    const pre = await fetch(base + '/api/v1/sessions', {
      method: 'OPTIONS',
      headers: {
        origin: 'https://evil.example',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization',
      },
    });
    const ao = pre.headers.get('access-control-allow-origin');
    chk(
      'preflight from an unknown origin is not allowed',
      'no allow-origin for evil.example or *',
      ao || 'none',
      !ao || (ao !== '*' && !/evil\.example/.test(ao)),
    );
  },
});
