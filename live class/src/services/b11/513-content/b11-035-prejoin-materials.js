// B11-035: preparation materials visible before joining: a pre-join page for enrolled students, with nothing but what was shared with them (LC-473).
import { multi, sget } from '../../../lib/b11.js';
export default multi({
  id: 'prejoin-materials',
  code: 'B11-035',
  group: 'content11',
  order: 4135,
  who: ['student', 'trainer', 'admin'],
  st: 'K',
  live: 'live/b11-prep.js',
  limit:
    'TEST IN BROWSER: from the dashboard open an upcoming class; the pre-join page must list the shared preparation files and open one through a signed link.',
  closes: {
    'LC-473': [
      'K',
      'Pre-join listing of shared materials for enrolled people, with signed links, is built and tested; the pre-join page needs a browser',
    ],
  },
  name: 'Preparation materials before joining',
  summary:
    'Enrolled students can see, before the class opens, the materials the trainer published to them (all participants or named people), with size and type, and fetch a short-lived signed link. Draft and removed materials are never shown.',
  actions: [
    sget(
      'Materials for this class',
      '/api/v1/sessions/:sid/b11/prejoin-materials',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'title', label: 'Material' },
          { key: 'ext', label: 'Type' },
          { key: 'size', label: 'Bytes' },
        ],
      },
      { auto: true, who: ['student', 'trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const rows = r => {
      const staff = ['lead', 'co', 'admin', 'assessor'].includes(r.access.relation);
      return ctx.db
        .t('materials')
        .where(
          m =>
            m.sessionId === r.session.id &&
            m.status === 'published' &&
            (staff || m.audience === 'all' || (Array.isArray(m.audience) && m.audience.includes(r.user.id))),
        );
    };
    ctx.route('GET', '/api/v1/sessions/:sid/b11/prejoin-materials', { need: 'access' }, r => ({
      result: {
        opensAt: r.session.plannedStart,
        rows: rows(r).map(m => ({
          id: m.id,
          title: m.title,
          ext: m.versions.at(-1)?.ext,
          size: m.versions.at(-1)?.size,
          version: m.currentVersion,
        })),
      },
    }));
    ctx.route('POST', '/api/v1/sessions/:sid/b11/prejoin-materials/:mid/link', { need: 'access' }, r => {
      const m = rows(r).find(x => x.id === r.params.mid);
      if (!m) throw new ctx.HttpError(404, 'material_not_found');
      return {
        result: {
          url: '/api/v1/links/mat/' + ctx.links.sign('mat', m.id + ':' + m.currentVersion, r.user.id, 300),
          expiresInSec: 300,
        },
      };
    });
  },
});
