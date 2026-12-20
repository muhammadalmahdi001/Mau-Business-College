// L7-008: move people into a tenant by student or staff number. The existing route needs internal user ids, which an
// administrator never sees. This one takes the numbers they know, moves everyone it can find, and says exactly who it could not.
export default {
  id: 'l7-tenant-members',
  order: 7308,
  group: 'l7',
  codes: {
    'L7-008': [
      'B',
      'Move people into a tenant by student or staff number, listing the numbers that were not found',
    ],
  },
  init(ctx) {
    ctx.route('POST', '/api/v1/b12/tenants/:tid/members-by-number', { need: 'admin' }, r => {
      const me = r.user.tenantId;
      if (me && me !== 'default') throw new ctx.HttpError(403, 'platform_admin_only');
      const t = ctx.db.t('b12_tenants').get(r.params.tid);
      if (!t) throw new ctx.HttpError(404, 'tenant_not_found');
      const b = ctx.validate(r.body, { numbers: 'arr:1..500' });
      const want = [...new Set(b.numbers.map(x => String(x).trim()).filter(Boolean))];
      const users = ctx.db.t('users');
      const byNum = new Map(users.all().map(u => [String(u.externalId).toLowerCase(), u]));
      const moved = [],
        missing = [],
        same = [];
      for (const n of want) {
        const u = byNum.get(n.toLowerCase());
        if (!u) {
          missing.push(n);
          continue;
        }
        if ((u.tenantId || 'default') === t.id) {
          same.push(n);
          continue;
        }
        users.update(u.id, { tenantId: t.id });
        moved.push(n);
      }
      ctx.log.audit(r, 'tenant.members_by_number', {
        id: t.id,
        moved: moved.length,
        missing: missing.length,
      });
      return { moved, alreadyThere: same, notFound: missing };
    });
  },
};
