// B11-036: approved class resources on the student dashboard: upcoming classes first, each with its shared materials (LC-481).
import { multi, sget } from '../../../lib/b11.js';
export default multi({
  id: 'dashboard-resources',
  code: 'B11-036',
  group: 'content11',
  order: 4136,
  who: ['student'],
  st: 'K',
  live: 'live/b11-prep.js',
  limit:
    'TEST IN BROWSER: the student dashboard must show a “Resources” card for the next classes with working links.',
  closes: {
    'LC-481': [
      'K',
      'Cross-class resource list ordered by next class, with counts and links, is built and tested; the dashboard card needs a browser',
    ],
  },
  name: 'Approved resources on the student dashboard',
  summary:
    'For the next classes of the student’s cohorts, lists the published materials shared with them, soonest class first, so preparation files are one tap from the dashboard.',
  actions: [
    sget(
      'My upcoming resources',
      '/api/v1/b11/dashboard-resources',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'title', label: 'Class' },
          { key: 'start', label: 'Starts', fmt: 'time' },
          { key: 'materials', label: 'Materials' },
        ],
      },
      { auto: true, who: ['student'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b11/dashboard-resources', { need: 'any', roles: ['student'] }, r => {
      const now = Date.now(),
        out = [];
      for (const s of ctx.db
        .t('sessions')
        .where(s => ['scheduled', 'open', 'live'].includes(s.status) && s.plannedEnd > now)) {
        const c = ctx.db.t('classes').get(s.classId);
        if (!c || c.drill || !ctx.portal.isEnrolled(r.user.externalId, c.cohortId)) continue;
        const ms = ctx.db
          .t('materials')
          .where(
            m =>
              m.sessionId === s.id &&
              m.status === 'published' &&
              (m.audience === 'all' || (Array.isArray(m.audience) && m.audience.includes(r.user.id))),
          );
        out.push({
          sessionId: s.id,
          title: c.title,
          start: s.plannedStart,
          materials: ms.length,
          items: ms.map(m => ({ id: m.id, title: m.title })),
        });
      }
      out.sort((a, b) => a.start - b.start);
      return { result: { rows: out.slice(0, 10) } };
    });
  },
});
