// B7-070: a trainer uploads materials early but chooses when students can see them; they appear by themselves at that time and students are told.
import { autoSvc, b7t } from '../../../lib/b7.js';
export default autoSvc({
  id: 'scheduled-material-release',
  code: 'B7-070',
  closes: { 'LC-473': ['P', 'Materials can be released to students at a chosen time'] },
  group: 'engage7',
  order: 912,
  name: 'Scheduled material release: files hidden until the time the trainer chose, then published and announced',
  who: ['teaching'],
  scope: 'session',
  summary:
    'The trainer schedules a material for a time (minutes from now or an exact time); it is set to draft so students cannot see it. Every minute due materials are published and enrolled students get one notification. Cancelling a schedule publishes nothing and keeps the file as draft.',
  def: {},
  labels: {},
  everyMs: 60000,
  rows: 'scheduled',
  cols: [
    { key: 'title', label: 'Material' },
    { key: 'releaseAt', label: 'Release at', fmt: 'time' },
    { key: 'state', label: 'State' },
  ],
  init(ctx) {
    const T = b7t(ctx)('releases');
    const who = r => {
      if (!ctx.rbac.isStaff(r)) throw new ctx.HttpError(403, 'staff_only');
    };
    ctx.route(
      'POST',
      '/api/v1/sessions/:sid/b7/materials/:mid/schedule',
      { need: 'teaching', status: 201 },
      r => {
        who(r);
        const b = ctx.validate(r.body, { inMinutes: 'int:1..43200?', at: 'str:8..40?' });
        const m = ctx.db.t('materials').get(r.params.mid);
        if (!m || m.sessionId !== r.session.id) throw new ctx.HttpError(404, 'material_not_found');
        const t = b.at ? Date.parse(b.at) : Date.now() + (b.inMinutes || 0) * 60000;
        if (!Number.isFinite(t) || t <= Date.now())
          throw new ctx.HttpError(400, 'release_time_must_be_future');
        T.all()
          .filter(x => x.materialId === m.id && x.state === 'waiting')
          .forEach(x => T.update(x.id, { state: 'cancelled' }));
        ctx.db.t('materials').update(m.id, { status: 'draft' });
        const row = T.insert({
          materialId: m.id,
          sessionId: r.session.id,
          title: m.title,
          releaseAt: t,
          state: 'waiting',
          by: r.user.id,
        });
        ctx.log.audit(r, 'b7.material.scheduled', { releaseAt: t }, m.id);
        return { row };
      },
    );
    ctx.route('DELETE', '/api/v1/sessions/:sid/b7/materials/:mid/schedule', { need: 'teaching' }, r => {
      who(r);
      const w = T.all().filter(x => x.materialId === r.params.mid && x.state === 'waiting');
      w.forEach(x => T.update(x.id, { state: 'cancelled' }));
      return { cancelled: w.length };
    });
  },
  run(ctx) {
    const T = b7t(ctx)('releases');
    let n = 0;
    for (const x of T.where(x => x.state === 'waiting' && x.releaseAt <= Date.now())) {
      const m = ctx.db.t('materials').get(x.materialId);
      if (!m) {
        T.update(x.id, { state: 'missing' });
        continue;
      }
      ctx.db.t('materials').update(m.id, { status: 'published' });
      T.update(x.id, { state: 'released', releasedAt: Date.now() });
      const s = ctx.db.t('sessions').get(x.sessionId);
      const c = s && ctx.kit.cls(s);
      if (c)
        ctx.notify(
          ctx.kit.rosterOf(s).filter(u => ctx.db.t('users').get(u)?.role === 'student'),
          {
            type: 'material.published',
            sessionId: s.id,
            title: 'New material',
            body: `${m.title} is now available for ${c.title}.`,
            dedupeKey: 'b7rel:' + x.id,
          },
        );
      ctx.bus.emit('material', m);
      n++;
    }
    return { released: n };
  },
  extra: ctx => ({
    scheduled: b7t(ctx)('releases')
      .all()
      .sort((a, b) => b.releaseAt - a.releaseAt)
      .slice(0, 50),
  }),
});
