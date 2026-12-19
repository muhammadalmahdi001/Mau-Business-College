// B6-092: lists every route with the access level and roles it requires, in a form that can be attached to the API specification as a security annex.
import { svc, get, tbl, F } from '../../../lib/b6.js';
export default svc({
  id: 'route-role-annex',
  code: 'B6-092',
  group: 'docs6',
  order: 757,
  who: ['admin', 'auditor'],
  name: 'Route access annex: who may call every route',
  closes: { 'LC-615': ['B', 'Per-route access requirements generated from the route table'] },
  summary:
    'Method, path, access level (public, any signed-in, member, staff, teaching, admin…) and the role list. Public routes are marked so they can be reviewed first.',
  actions: [
    get(
      'Annex',
      '/api/v1/b6/docs/route-roles',
      tbl('rows', 'method|Method', 'path|Path', 'need|Access', 'roles|Roles', 'public|Public|bool'),
      { auto: true, fields: [F.text('q', 'Path contains')] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/docs/route-roles', { need: 'any', roles: ['admin', 'auditor'] }, r => {
      const b = ctx.validate(r.query, { q: 'str:0..60?' });
      let rows = ctx.routeTable.map(rt => ({
        method: rt.method,
        path: rt.p,
        need: rt.opts.public ? 'public' : rt.opts.need || 'any',
        roles: (rt.opts.roles || []).join(', '),
        public: !!rt.opts.public,
      }));
      if (b.q) rows = rows.filter(x => x.path.includes(b.q));
      return {
        total: rows.length,
        publicRoutes: rows.filter(x => x.public).length,
        rows: rows.slice(0, 1500),
      };
    });
  },
});
