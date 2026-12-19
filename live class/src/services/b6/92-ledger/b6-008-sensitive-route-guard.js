// B6-008: finds routes that look sensitive by name or by need level and logs privileged reads of any that the older path-pattern logger does not cover.
import { svc, get, tbl } from '../../../lib/b6.js';
const RE_OLD =
  /\/(attendance|moderation|recordings|chat-export|feedback|participation-summary|incidents|audit|notes\/private)/;
const RE_SENS =
  /(privacy|evidence|export|dsr|legal-hold|retention|breach|consent|mfa|keys|backup|break-glass|identity|users|transcript|private|passback|secrets)/i;
export default svc({
  id: 'sensitive-route-guard',
  code: 'B6-008',
  group: 'ledger6',
  order: 607,
  who: ['admin', 'auditor'],
  name: 'Sensitive-route guard: automatic discovery and access logging of sensitive routes',
  closes: {
    'LC-291': [
      'B',
      'Sensitive routes found from the route table; privileged reads logged without hand-edited patterns',
    ],
  },
  summary:
    'At start-up every route is classified: admin- or auditor-only routes, and routes whose path names privacy, evidence, export, backup, keys and similar. Privileged GETs on routes the older logger misses are written to the ledger (once per minute per person and path).',
  actions: [
    get(
      'Route coverage',
      '/api/v1/b6/sensitive-routes',
      tbl('rows', 'method|Method', 'path|Path', 'why|Why sensitive', 'logger|Logged by'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const cls = rt => {
      const need = rt.opts.need;
      const why =
        need === 'admin' || need === 'auditor' ? 'need=' + need : RE_SENS.test(rt.p) ? 'path name' : null;
      return why;
    };
    const rows = () =>
      ctx.routeTable
        .filter(rt => !rt.opts.public)
        .map(rt => ({ rt, why: cls(rt) }))
        .filter(x => x.why)
        .map(x => ({
          method: x.rt.method,
          path: x.rt.p,
          why: x.why,
          logger: RE_OLD.test(x.rt.p)
            ? 'privileged-access-log (P05)'
            : x.rt.method === 'GET'
              ? 'B6-008'
              : 'route handler audit',
        }));
    const seen = new Map();
    ctx.hooks.around.push(async (r, route, next) => {
      const out = await next();
      if (r.method === 'GET' && r.user && !RE_OLD.test(r.path) && cls(route) && r.user.role !== 'student') {
        const k = r.user.id + r.path;
        if (Date.now() - (seen.get(k) || 0) > 60000) {
          seen.set(k, Date.now());
          ctx.audit.append({
            type: 'b6.sensitive.read',
            sessionId: r.session?.id,
            actorId: r.user.id,
            actorRole: r.user.role,
            correlationId: r.correlationId,
            payload: { route: route.p, path: r.path },
          });
        }
      }
      return out;
    });
    ctx.route('GET', '/api/v1/b6/sensitive-routes', { need: 'any', roles: ['admin', 'auditor'] }, () => {
      const l = rows();
      return { rows: l, total: l.length, coveredByB6: l.filter(x => x.logger === 'B6-008').length };
    });
  },
});
