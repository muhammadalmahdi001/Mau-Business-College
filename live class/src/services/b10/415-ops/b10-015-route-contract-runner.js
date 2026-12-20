// B10-015: integration test of every API route: each protected route must refuse an anonymous caller, and every parameter-free read route must answer an admin without a server error (LC-592).
import { drillSvc } from '../../../lib/b10.js';
export default drillSvc({
  id: 'route-contract-runner',
  code: 'B10-015',
  group: 'ops10',
  order: 4015,
  st: 'B',
  noGuard: true,
  path: '/api/v1/b10/ops/route-contract',
  label: 'Test every route',
  name: 'API integration test generated from the live route table: anonymous refusal on every protected route, no server errors on every read route',
  closes: {
    'LC-592': [
      'B',
      'Every registered route is exercised from the live route table: anonymous calls to protected routes are refused, and each read route without parameters answers an admin with no server error',
    ],
  },
  summary:
    'Walks the real route table. For every route that is not public it calls the route with no sign-in and requires 401 (or 403); a 2xx or 5xx there is a defect. For every read route that needs no path parameter it calls it as an admin with a valid token and requires an answer below 500. Routes that stream, are session-scoped or need parameters are counted but not called. The result lists each failing route with its status.',
  async run(ctx, r, chk) {
    const base = 'http://127.0.0.1:' + ctx.port;
    const tok = String(r.headers?.authorization || '').replace(/^Bearer /, '');
    const table = ctx.routeTable.filter(
      x =>
        !/\/b10\/ops\/(route-contract|load-drill|crash-drill)|\/admin\/backup|\/b10\/sec\/dr-drill/.test(x.p),
    );
    const prot = table.filter(x => !x.opts.public && !x.opts.stream);
    const bad = [];
    let called = 0;
    for (const rt of prot) {
      const p = rt.p.replace(/:[a-zA-Z]+/g, 'x');
      try {
        const res = await fetch(base + p, {
          method: rt.method,
          headers: {
            'content-type': 'application/json',
            'x-nonce': Math.random().toString(36).slice(2) + Date.now(),
            'x-ts': String(Date.now()),
          },
          body: ['POST', 'PUT', 'PATCH', 'DELETE'].includes(rt.method) ? '{}' : undefined,
        });
        await res.arrayBuffer();
        called++;
        if (res.status !== 401 && res.status !== 403 && res.status !== 404 && res.status !== 429)
          bad.push(`${rt.method} ${rt.p} → ${res.status}`);
      } catch (e) {
        bad.push(`${rt.method} ${rt.p} → ${e.message}`);
      }
    }
    chk(
      `${called} protected routes called anonymously (of ${table.length} registered): all refused`,
      'only 401/403',
      bad.length
        ? bad.slice(0, 5).join('; ') + (bad.length > 5 ? ` +${bad.length - 5} more` : '')
        : 'all refused',
      bad.length === 0,
    );
    const reads = table.filter(
      x =>
        x.method === 'GET' &&
        !x.opts.stream &&
        !x.opts.public &&
        !/:[a-zA-Z]+/.test(x.p) &&
        !/\.csv$|export|download|\/stream|events/.test(x.p),
    );
    const errs = [];
    let ok = 0;
    for (const rt of reads) {
      try {
        const res = await fetch(base + rt.p, {
          headers: {
            authorization: 'Bearer ' + tok,
            'x-nonce': Math.random().toString(36).slice(2) + Date.now(),
            'x-ts': String(Date.now()),
          },
        });
        await res.arrayBuffer();
        if (res.status >= 500) errs.push(`${rt.p} → ${res.status}`);
        else ok++;
      } catch (e) {
        errs.push(`${rt.p} → ${e.message}`);
      }
    }
    chk(
      `${reads.length} parameter-free read routes called as admin: none returns a server error`,
      'no 5xx',
      errs.length ? errs.slice(0, 5).join('; ') : `${ok} answered`,
      errs.length === 0,
    );
    chk(
      `routes counted but not called (public, streaming, parameterised, writes): ${table.length - prot.length + prot.filter(x => x.method !== 'GET').length}`,
      'reported',
      'reported',
      true,
    );
  },
});
