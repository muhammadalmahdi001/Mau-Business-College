import fs from 'node:fs';
export default {
  id: 'material-access',
  order: 57,
  codes: {
    'LC-336': ['B', 'Class resource panel (list)'],
    'LC-334': ['B', 'Share with all participants'],
    'LC-335': ['B', 'Share with selected participants'],
    'LC-332': ['B', 'Trainer-approved material removal (soft, versions retained for evidence)'],
    'LC-333': ['B', 'Material version evidence kept; version used recorded when presented'],
    'LC-338': ['B', 'Material access events recorded'],
    'LC-473': [
      'P',
      'Preparation materials shown to students',
      'Only visible inside the class room after joining; no pre-join page',
    ],
    'LC-481': ['P', 'Approved class resources listed', 'Inside class room only, not on student dashboard'],
    'LC-459': ['B', 'Trainer prepares class materials before class starts'],
  },
  init(ctx) {
    const M = () => ctx.db.t('materials');
    const visible = (m, r) =>
      m.status === 'published' &&
      (ctx.rbac.isStaff(r) ||
        r.access.relation === 'assessor' ||
        m.audience === 'all' ||
        (Array.isArray(m.audience) && m.audience.includes(r.user.id)));
    ctx.route('GET', '/api/v1/sessions/:sid/materials', { need: 'access' }, r => ({
      materials: M()
        .where(
          m =>
            m.sessionId === r.session.id &&
            (m.status !== 'removed' || ctx.rbac.isStaff(r)) &&
            (ctx.rbac.isStaff(r) || visible(m, r)),
        )
        .map(m => ({
          id: m.id,
          title: m.title,
          status: m.status,
          audience: ctx.rbac.isStaff(r) ? m.audience : undefined,
          currentVersion: m.currentVersion,
          ext: m.versions.at(-1)?.ext,
          size: m.versions.at(-1)?.size,
          versions: ctx.rbac.isStaff(r) ? m.versions : undefined,
        })),
    }));
    ctx.route('PUT', '/api/v1/sessions/:sid/materials/:mid/audience', { need: 'teaching' }, r => {
      const m = M().get(r.params.mid);
      if (!m || m.sessionId !== r.session.id) throw new ctx.HttpError(404, 'material_not_found');
      const b = ctx.validate(r.body, { audience: 'arr:..30?', all: 'bool?' });
      M().update(m.id, { audience: b.all ? 'all' : b.audience || [] });
      ctx.log.audit(r, 'material.audience.changed', { all: !!b.all, count: b.audience?.length }, m.id);
      return { ok: true };
    });
    ctx.route('DELETE', '/api/v1/sessions/:sid/materials/:mid', { need: 'staff' }, r => {
      const m = M().get(r.params.mid);
      if (!m || m.sessionId !== r.session.id) throw new ctx.HttpError(404, 'material_not_found');
      M().update(m.id, { status: 'removed', removedBy: r.user.id, removedAt: Date.now() });
      ctx.log.audit(r, 'material.removed', {}, m.id);
      ctx.rt.publish(r.session.id, 'materials.changed', {});
      return { ok: true };
    });
    ctx.route('POST', '/api/v1/sessions/:sid/materials/:mid/link', { need: 'access' }, r => {
      const m = M().get(r.params.mid);
      if (!m || m.sessionId !== r.session.id || !visible(m, r))
        throw new ctx.HttpError(404, 'material_not_found');
      return {
        url:
          '/api/v1/links/mat/' +
          ctx.links.sign('mat', m.id + ':' + (r.query.v || m.currentVersion), r.user.id, 300),
        expiresInSec: 300,
      };
    });
    ctx.route('GET', '/api/v1/links/mat/:token', { public: true, stream: true }, r => {
      const { id, user } = ctx.links.verify(r.params.token, 'mat');
      const [mid, v] = id.split(':');
      const m = M().get(mid);
      if (!m || m.status !== 'published') throw new ctx.HttpError(404, 'material_not_found');
      const s = ctx.db.t('sessions').get(m.sessionId),
        cls = ctx.db.t('classes').get(s.classId);
      const a = ctx.authz.resolve(user, s, cls);
      if (!a.allowed) throw new ctx.HttpError(403, 'forbidden');
      const staff = ['lead', 'co', 'admin', 'assessor'].includes(a.relation);
      if (!staff && !(m.audience === 'all' || m.audience.includes(user.id)))
        throw new ctx.HttpError(403, 'not_shared_with_you');
      const ver = m.versions.find(x => x.v === +v);
      const f = ctx.matDir(m.id, +v);
      if (!ver || !fs.existsSync(f)) throw new ctx.HttpError(404, 'version_not_found');
      ctx.db.t('material_access').insert({ materialId: m.id, v: +v, userId: user.id, ts: Date.now() });
      const mime =
        {
          pdf: 'application/pdf',
          png: 'image/png',
          jpg: 'image/jpeg',
          jpeg: 'image/jpeg',
          gif: 'image/gif',
          webp: 'image/webp',
          txt: 'text/plain; charset=utf-8',
          csv: 'text/csv',
        }[ver.ext] || 'application/octet-stream';
      const buf = fs.readFileSync(f);
      r.res.writeHead(200, {
        ...ctx.secHeaders,
        'content-type': mime,
        'content-length': buf.length,
        'content-disposition': `${['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ver.ext) ? 'inline' : 'attachment'}; filename="${ver.name}"`,
        'cache-control': 'private, no-store',
      });
      r.res.end(buf);
    });
  },
};
