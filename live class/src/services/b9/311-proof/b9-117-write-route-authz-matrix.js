// B9-117: every state-changing route with a role requirement is called by roles that must be refused (LC-593).
import { drillSvc, tokenFor, selfCall } from '../../../lib/b9.js';
const ROLE_NEED = {
  admin: ['trainer', 'student'],
  auditor: ['admin', 'trainer', 'student'],
  staff: ['student'],
  teaching: ['student'],
  lead: ['student'],
};
export default drillSvc({
  id: 'write-route-authz-matrix',
  code: 'B9-117',
  order: 2117,
  path: '/api/v1/b9/proof/write-authz-matrix',
  closes: {
    'LC-593': [
      'B',
      'Every role-restricted write route is called by a role that must be refused and by an anonymous caller; none may succeed',
    ],
  },
  name: 'Write-route authorisation matrix: every role-restricted write refuses the wrong role',
  summary:
    'Takes every POST, PUT, PATCH and DELETE route that demands a role (admin, auditor, staff, teaching or lead) and calls it with dummy parameters and an empty body as each role that must be refused (for example a student on an administrator route) and with no token. A 2xx answer or a server error is a failure. Routes that start long jobs or change settings are included deliberately: an empty body from the wrong role is refused before anything runs.',
  async run(ctx, r, chk) {
    const toks = {
      admin: tokenFor(ctx, 'ADM001'),
      trainer: tokenFor(ctx, 'TR002'),
      student: tokenFor(ctx, 'ST008'),
    };
    const routes = ctx.routeTable.filter(
      x =>
        x.method !== 'GET' &&
        ROLE_NEED[x.opts?.need] &&
        !/^\/api\/v1\/b9\/proof\//.test(x.p) &&
        !/\/auth\//.test(x.p),
    );
    chk('role-restricted write routes found', '> 100', routes.length, routes.length > 100);
    let tried = 0;
    const bad = [];
    for (const x of routes) {
      const p = x.p.replace(/:[a-zA-Z]+/g, 'x');
      const who = [...ROLE_NEED[x.opts.need]];
      const res = [];
      for (const w of who)
        res.push([
          w,
          (await selfCall(ctx, toks[w] || toks.student, x.method, p, x.method === 'DELETE' ? undefined : {}))
            .status,
        ]);
      const an = await fetch(`http://127.0.0.1:${ctx.port}${p}`, {
        method: x.method,
        headers: { 'content-type': 'application/json' },
        body: x.method === 'DELETE' ? undefined : '{}',
      });
      await an.arrayBuffer();
      res.push(['anonymous', an.status]);
      for (const [w, s] of res) {
        tried++;
        if (![401, 403, 404, 405, 400, 409, 429].includes(s)) bad.push(`${x.method} ${x.p} as ${w}: ${s}`);
      }
    }
    chk('calls made', '> 300', tried, tried > 300);
    chk('calls answered 2xx or 5xx', 0, bad.length, !bad.length);
    for (const b of bad.slice(0, 20)) chk(b, '401/403/404/…', 'not refused', false);
  },
});
