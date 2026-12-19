// B5-067: one list of a student's own attendance disputes and correction requests with status and how long each has been open.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'my-requests-tracker',
  code: 'B5-067',
  group: 'student',
  order: 388,
  who: ['student'],
  name: 'My requests: disputes and corrections with status and age',
  summary:
    'Combines your attendance disputes and any correction requests concerning you. Shows class, what was asked, current status and days open so you know whether to chase. Only your own records.',
  actions: [
    get(
      'My requests',
      '/api/v1/b5/student/requests',
      tbl('rows', 'kind|Type', 'title|Class', 'detail|Detail', 'status|Status', 'daysOpen|Days open'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const T = n => ctx.db.t(n);
    const now = Date.now();
    const cls = sid => {
      const s = T('sessions').get(sid);
      return s ? ctx.kit.cls(s)?.title : '(removed)';
    };
    ctx.route('GET', '/api/v1/b5/student/requests', { need: 'any', roles: ['student'] }, r => {
      const rows = [
        ...T('disputes')
          .where(d => d.userId === r.user.id)
          .map(d => ({
            kind: 'dispute',
            title: cls(d.sessionId),
            detail: String(d.reason || '').slice(0, 80),
            status: d.status,
            at: d.createdAt,
          })),
        ...T('att_corrections')
          .where(c => c.userId === r.user.id)
          .map(c => ({
            kind: 'correction',
            title: cls(c.sessionId),
            detail: `${c.fromStatus} → ${c.toStatus}`,
            status: c.status,
            at: c.createdAt,
          })),
      ]
        .sort((a, b) => b.at - a.at)
        .map(x => ({
          ...x,
          daysOpen: ['open', 'pending'].includes(x.status)
            ? Math.round((10 * (now - x.at)) / 86400000) / 10
            : null,
        }));
      return { rows, open: rows.filter(x => x.daysOpen !== null).length };
    });
  },
});
