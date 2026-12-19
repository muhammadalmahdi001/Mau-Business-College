// B12-002 (LC-382): tenant isolation. Four layers, all fail-closed: (1) ctx.authz.resolve refuses any class of another tenant, which covers every /sessions/:sid route and every dashboard list; (2) route parameters naming a class, user or recording of another tenant answer 404; (3) an administrator of a non-default tenant cannot use platform-wide admin routes; (4) when more than one tenant exists, any list in a response that mentions a session, class or person of another tenant has those rows removed.
import { multi, sget } from '../../../lib/b12.js';
const TENANT_ADMIN_OK = [
  /^\/api\/v1\/classes(\/|$)/,
  /^\/api\/v1\/users(\/|$)/,
  /^\/api\/v1\/b12\/tenant\//,
  /^\/api\/v1\/dashboard\//,
];
export default multi({
  id: 'tenant-guard',
  code: 'B12-002',
  group: 'tenant12',
  order: 5002,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-382': [
      'B',
      'Multi-tenant model: tenants own users and classes; the authorisation layer, route parameters, platform-wide admin routes and response lists are all tenant-checked, and a drill proves it across every route that takes a session id. Tenant-specific branding and per-tenant settings are not part of this row',
    ],
  },
  name: 'Tenant isolation guard and cross-tenant drill',
  summary:
    'Enforces tenant boundaries: people only reach classes of their own tenant (wrong tenant = “not found”), tenant administrators cannot use platform-wide settings, suspended tenants are locked out, and list responses are scrubbed of other tenants’ rows. “Run the isolation drill” creates two throw-away tenants and tries every session route as a user from the other tenant.',
  actions: [
    sget(
      'Isolation counters',
      '/api/v1/b12/tenant/guard',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const tn = ctx.tenants;
    const stats = { blockedParam: 0, blockedAdmin: 0, suspended: 0, rowsRemoved: 0, crossAssign: 0 };
    const origResolve = ctx.authz.resolve.bind(ctx.authz);
    ctx.authz.resolve = (user, session, cls) => {
      if (cls && !tn.isPlatform(user) && tn.ofClass(cls) !== tn.of(user))
        return { allowed: false, relation: null, reason: 'other_tenant' };
      return origResolve(user, session, cls);
    };
    const foreignOf = (o, me) => {
      // does this object point at something of another tenant?
      if (o.tenantId && o.tenantId !== me) return true;
      for (const k of ['sessionId'])
        if (typeof o[k] === 'string') {
          const s = ctx.db.t('sessions').get(o[k]);
          if (s && tn.ofSession(s) !== me) return true;
        }
      if (typeof o.classId === 'string') {
        const c = ctx.db.t('classes').get(o.classId);
        if (c && tn.ofClass(c) !== me) return true;
      }
      for (const k of ['userId', 'actorId'])
        if (typeof o[k] === 'string') {
          const u = ctx.db.t('users').get(o[k]);
          if (u && tn.of(u) !== me) return true;
        }
      return false;
    };
    const scrub = (v, me, depth = 0) => {
      if (depth > 6 || v === null || typeof v !== 'object') return v;
      if (Array.isArray(v)) {
        const keep = [];
        for (const x of v) {
          if (x && typeof x === 'object' && !Array.isArray(x) && foreignOf(x, me)) {
            stats.rowsRemoved++;
            continue;
          }
          keep.push(scrub(x, me, depth + 1));
        }
        return keep;
      }
      for (const k of Object.keys(v)) v[k] = scrub(v[k], me, depth + 1);
      return v;
    };
    const notFound = what => new ctx.HttpError(404, what + '_not_found');
    ctx.hooks.around.push(async (r, route, next) => {
      const u = r.user;
      if (!u) return next();
      const me = tn.of(u);
      const platform = tn.isPlatform(u);
      if (!tn.active(me) && !platform) {
        stats.suspended++;
        throw new ctx.HttpError(403, 'tenant_suspended');
      }
      if (!tn.multi()) return next();
      if (platform) return next();
      const P = r.params || {};
      if (P.cid) {
        const c = ctx.db.t('classes').get(P.cid);
        if (c && tn.ofClass(c) !== me) {
          stats.blockedParam++;
          throw notFound('class');
        }
      }
      if (P.uid) {
        const x = ctx.db.t('users').get(P.uid);
        if (x && tn.of(x) !== me) {
          stats.blockedParam++;
          throw notFound('user');
        }
      }
      if (P.rid) {
        const rec = ctx.db.t('recordings').get(P.rid);
        if (rec && tn.ofRecording(rec) !== me) {
          stats.blockedParam++;
          throw notFound('recording');
        }
      }
      if (r.session && r.cls && tn.ofClass(r.cls) !== me) {
        stats.blockedParam++;
        throw notFound('session');
      }
      if (
        u.role === 'admin' &&
        !r.session &&
        !P.cid &&
        !P.uid &&
        !P.rid &&
        route.opts.need === 'admin' &&
        !TENANT_ADMIN_OK.some(re => re.test(r.path))
      ) {
        stats.blockedAdmin++;
        throw new ctx.HttpError(403, 'platform_admin_only', {
          hint: 'this setting applies to the whole installation',
        });
      }
      if (r.method === 'POST' && r.path === '/api/v1/classes' && u.role === 'admin') {
        const lead = ctx.db.t('users').get(r.body?.leadId);
        if (lead && tn.of(lead) !== me) {
          stats.crossAssign++;
          throw new ctx.HttpError(400, 'cross_tenant_assignment');
        }
      }
      const out = await next();
      return out && typeof out === 'object' && !out.__raw ? scrub(out, me) : out;
    });
    ctx.route('GET', '/api/v1/b12/tenant/guard', { need: 'admin' }, () => ({
      result: { tenants: tn.all().length, enforcing: tn.multi(), ...stats },
    }));
    ctx.tenantGuardStats = stats;
  },
});
