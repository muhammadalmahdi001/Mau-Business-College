// B5-081: who opened or downloaded recordings, with students flagged when they accessed a class they are not enrolled in or downloaded unusually often.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'recording-access-report',
  code: 'B5-081',
  group: 'governance2',
  order: 422,
  who: ['admin', 'auditor'],
  name: 'Recording access report with enrolment and download-volume flags',
  summary:
    'Per viewer: views, downloads and distinct classes opened over the last N days (default 30). A student is flagged when a recording belongs to a cohort they are not enrolled in, or when downloads reach the limit (default 3).',
  actions: [
    get(
      'Report',
      '/api/v1/b5/governance/recording-access',
      tbl(
        'rows',
        'name|Viewer',
        'role|Role',
        'views|Views',
        'downloads|Downloads',
        'classes|Classes',
        'flags|Flags',
      ),
      { fields: [F.num('days', 'Days', 30), F.num('dl', 'Download flag at', 3)] },
    ),
  ],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b5/governance/recording-access',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const days = Math.max(1, Math.min(365, Number(r.query.days) || 30)),
          dl = Math.max(1, Number(r.query.dl) || 3);
        const since = Date.now() - days * 86400000;
        const by = new Map();
        for (const v of ctx.db.t('rec_views').where(v => v.ts >= since)) {
          const rec = ctx.db.t('recordings').get(v.recordingId);
          const s = rec && ctx.db.t('sessions').get(rec.sessionId);
          const k = s && ctx.kit.cls(s);
          const x = by.get(v.userId) || { views: 0, downloads: 0, classes: new Set(), foreign: 0 };
          x.views++;
          if (v.download) x.downloads++;
          if (s) x.classes.add(s.id);
          const u = ctx.db.t('users').get(v.userId);
          if (u?.role === 'student' && k && !ctx.portal.isEnrolled(u.externalId, k.cohortId)) x.foreign++;
          by.set(v.userId, x);
        }
        const rows = [...by]
          .map(([u, x]) => {
            const flags = [];
            if (x.foreign) flags.push(`${x.foreign} view(s) outside own cohorts`);
            if (x.downloads >= dl) flags.push(`${x.downloads} downloads`);
            return {
              name: ctx.kit.userName(u),
              role: ctx.db.t('users').get(u)?.role,
              views: x.views,
              downloads: x.downloads,
              classes: x.classes.size,
              flags: flags.join('; ') || '—',
            };
          })
          .sort((a, b) => b.views - a.views);
        return { days, rows, flagged: rows.filter(x => x.flags !== '—').length };
      },
    );
  },
});
