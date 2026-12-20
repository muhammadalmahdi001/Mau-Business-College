export default {
  id: 'identity-mapping',
  order: 5.5,
  codes: {
    'LC-058': ['B', 'External portal identity mapped to stable internal user id'],
    'LC-521': ['B', 'Explicit portal-id to subsystem-id mapping table'],
    'LC-522': ['B', 'Email never used as permanent key (externalId + internal id)'],
  },
  init(ctx) {
    const T = () => ctx.db.t('users');
    ctx.identity = {
      resolve(p) {
        let u = T().find(x => x.externalId === p.externalId);
        if (!u)
          u = T().insert({
            externalId: p.externalId,
            name: p.name,
            role: p.role,
            active: true,
            source: ctx.portal.kind,
          });
        else if (u.name !== p.name || u.role !== p.role) T().update(u.id, { name: p.name, role: p.role });
        return u;
      },
      ensure(ext) {
        const p = ctx.portal.profile(ext);
        return p ? this.resolve(p) : null;
      },
      publicView: u => ({ id: u.id, externalId: u.externalId, name: u.name, role: u.role }),
    };
    ctx.route('GET', '/api/v1/identity/mappings', { need: 'admin' }, () => ({
      mappings: T()
        .all()
        .map(u => ({ internalId: u.id, externalId: u.externalId, role: u.role, active: u.active })),
    }));
  },
};
