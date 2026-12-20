// B12-001 (part of LC-382): the tenant registry. A tenant is one organisation sharing this installation (a college, a campus, a training partner). Every user and class belongs to exactly one tenant; nothing existing changes because everything starts in the tenant "default".
// Rules: a user's tenant is explicit (user.tenantId) or inferred from the longest matching external-id prefix of a tenant, else "default". A class belongs to the tenant stored on it, else to its lead trainer's tenant. A "platform admin" is an administrator whose own tenant is "default"; an administrator of any other tenant only manages that tenant.
import { multi, sget, act } from '../../../lib/b12.js';
export default multi({
  id: 'tenant-registry',
  code: 'B12-001',
  group: 'tenant12',
  order: 5001,
  who: ['admin'],
  st: 'B',
  name: 'Tenants: organisations sharing one installation',
  summary:
    'Create tenants, give each a prefix for its external ids (so new people land in the right tenant automatically), move people and classes between tenants, and suspend a whole tenant. Only platform administrators (administrators of the default tenant) can do this; a tenant administrator sees a summary of their own tenant.',
  actions: [
    sget(
      'Tenants',
      '/api/v1/b12/tenants',
      { type: 'table', path: 'tenants', columns: ['id', 'name', 'status', 'users', 'classes'] },
      { auto: true, who: ['admin'] },
    ),
    act(
      'create',
      'Create a tenant',
      'POST',
      '/api/v1/b12/tenants',
      { type: 'kv', path: 'tenant' },
      {
        who: ['admin'],
        fields: [
          { name: 'id', type: 'text', label: 'Short id (letters, digits, dash)' },
          { name: 'name', type: 'text', label: 'Name' },
          { name: 'prefixes', type: 'text', label: 'External-id prefixes, comma separated (optional)' },
        ],
      },
    ),
  ],
  routes(ctx) {
    const T = () => ctx.db.t('b12_tenants');
    if (!T().get('default'))
      T().insert({
        id: 'default',
        name: 'Default tenant',
        status: 'active',
        prefixes: [],
        createdAt: Date.now(),
      });
    const users = () => ctx.db.t('users');
    const tenants = () => T().all();
    const ofUser = u => {
      if (!u) return 'default';
      if (u.tenantId) return u.tenantId;
      let best = null;
      for (const t of tenants())
        for (const p of t.prefixes || [])
          if (p && String(u.externalId || '').startsWith(p) && (!best || p.length > best.len))
            best = { id: t.id, len: p.length };
      return best?.id || 'default';
    };
    const ofClass = c => {
      if (!c) return 'default';
      if (c.tenantId) return c.tenantId;
      return ofUser(users().get(c.leadId));
    };
    const ofSession = s => ofClass(s && ctx.db.t('classes').get(s.classId));
    const isPlatform = u => !!u && u.role === 'admin' && ofUser(u) === 'default';
    ctx.tenants = {
      of: ofUser,
      ofClass,
      ofSession,
      isPlatform,
      all: tenants,
      get: id => T().get(id),
      multi: () => tenants().length > 1,
      active: id => T().get(id)?.status !== 'suspended',
      ofRecording: rec => ofSession(rec && ctx.db.t('sessions').get(rec.sessionId)),
    };
    ctx.bus.on('class.created', ({ cls }) => {
      const t = cls.createdBy ? ofUser(users().get(cls.createdBy)) : 'default';
      const owner =
        t === 'default' || users().get(cls.createdBy)?.role !== 'admin' ? ofUser(users().get(cls.leadId)) : t;
      if (owner !== 'default' || cls.tenantId) ctx.db.t('classes').update(cls.id, { tenantId: owner });
    });
    const platform = r => {
      if (!isPlatform(r.user))
        throw new ctx.HttpError(403, 'platform_admin_only', {
          hint: 'only an administrator of the default tenant manages tenants',
        });
    };
    const view = t => ({
      ...t,
      users: users()
        .all()
        .filter(u => ofUser(u) === t.id).length,
      classes: ctx.db
        .t('classes')
        .all()
        .filter(c => ofClass(c) === t.id).length,
    });
    ctx.route('GET', '/api/v1/b12/tenants', { need: 'admin' }, r => {
      platform(r);
      return { tenants: tenants().map(view) };
    });
    ctx.route('GET', '/api/v1/b12/tenant/me', { need: 'any' }, r => {
      const t = T().get(ofUser(r.user));
      return {
        tenant: { id: t.id, name: t.name, status: t.status },
        platformAdmin: isPlatform(r.user),
        ...(r.user.role === 'admin' ? { counts: { users: view(t).users, classes: view(t).classes } } : {}),
      };
    });
    ctx.route('POST', '/api/v1/b12/tenants', { need: 'admin', status: 201 }, r => {
      platform(r);
      const b = ctx.validate(r.body, { id: 'str:2..30', name: 'str:2..120', prefixes: 'str:0..200?' });
      if (!/^[a-z0-9][a-z0-9-]*$/.test(b.id))
        throw new ctx.HttpError(400, 'bad_tenant_id', { hint: 'lower-case letters, digits and dashes' });
      if (T().get(b.id)) throw new ctx.HttpError(409, 'tenant_exists');
      const prefixes = (b.prefixes || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean);
      for (const p of prefixes) {
        const clash = tenants().find(t => (t.prefixes || []).includes(p));
        if (clash) throw new ctx.HttpError(409, 'prefix_in_use', { by: clash.id });
      }
      const t = T().insert({ id: b.id, name: b.name, status: 'active', prefixes, createdAt: Date.now() });
      ctx.log.audit(r, 'tenant.created', { id: t.id });
      return { tenant: view(t) };
    });
    ctx.route('POST', '/api/v1/b12/tenants/:tid/status', { need: 'admin' }, r => {
      platform(r);
      const t = T().get(r.params.tid);
      if (!t) throw new ctx.HttpError(404, 'tenant_not_found');
      if (t.id === 'default') throw new ctx.HttpError(400, 'default_tenant_cannot_be_suspended');
      const b = ctx.validate(r.body, { status: 'enum:active|suspended' });
      T().update(t.id, { status: b.status });
      ctx.log.audit(r, 'tenant.status', { id: t.id, status: b.status });
      return { tenant: view(T().get(t.id)) };
    });
    ctx.route('POST', '/api/v1/b12/tenants/:tid/members', { need: 'admin' }, r => {
      platform(r);
      const t = T().get(r.params.tid);
      if (!t) throw new ctx.HttpError(404, 'tenant_not_found');
      const b = ctx.validate(r.body, { userIds: 'arr:1..500' });
      let n = 0;
      for (const id of b.userIds.filter(x => typeof x === 'string')) {
        const u = users().get(id);
        if (!u) continue;
        users().update(id, { tenantId: t.id });
        n++;
      }
      ctx.log.audit(r, 'tenant.members_set', { id: t.id, moved: n });
      return { moved: n, tenant: view(T().get(t.id)) };
    });
    ctx.route('POST', '/api/v1/b12/tenants/:tid/classes', { need: 'admin' }, r => {
      platform(r);
      const t = T().get(r.params.tid);
      if (!t) throw new ctx.HttpError(404, 'tenant_not_found');
      const b = ctx.validate(r.body, { classIds: 'arr:1..500' });
      let n = 0;
      for (const id of b.classIds.filter(x => typeof x === 'string')) {
        if (!ctx.db.t('classes').get(id)) continue;
        ctx.db.t('classes').update(id, { tenantId: t.id });
        n++;
      }
      ctx.log.audit(r, 'tenant.classes_set', { id: t.id, moved: n });
      return { moved: n, tenant: view(T().get(t.id)) };
    });
  },
});
