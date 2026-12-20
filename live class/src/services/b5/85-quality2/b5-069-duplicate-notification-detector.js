// B5-069: finds identical notifications (same person, type and text) delivered more than once within a short window — a sign of a missing dedupe key.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'duplicate-notification-detector',
  code: 'B5-069',
  group: 'quality2',
  order: 400,
  who: ['admin'],
  name: 'Duplicate notification detector: same message sent twice to one person',
  summary:
    'Groups notifications by recipient, type, title and body; any group with more than one row inside the window (default 10 minutes) is reported with the notification type that produced it, so the missing dedupe key can be found.',
  actions: [
    get(
      'Scan',
      '/api/v1/b5/quality/duplicate-notifications',
      tbl('rows', 'type|Type', 'name|Recipient', 'title|Title', 'copies|Copies', 'spanSec|Span (s)'),
      { fields: [F.num('windowMin', 'Window (min)', 10)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/quality/duplicate-notifications', { need: 'admin' }, r => {
      const w = Math.max(1, Number(r.query.windowMin) || 10) * 60000;
      const g = new Map();
      for (const n of ctx.db.t('notifications').all()) {
        const k = [n.userId, n.type, n.title, n.body].join('\u0001');
        (g.get(k) || g.set(k, []).get(k)).push(n);
      }
      const rows = [];
      for (const l of g.values()) {
        if (l.length < 2) continue;
        l.sort((a, b) => a.createdAt - b.createdAt);
        let run = [l[0]];
        const flush = () => {
          if (run.length > 1)
            rows.push({
              type: run[0].type,
              name: ctx.kit.userName(run[0].userId),
              title: run[0].title,
              copies: run.length,
              spanSec: Math.round((run.at(-1).createdAt - run[0].createdAt) / 1000),
            });
        };
        for (const n of l.slice(1)) {
          if (n.createdAt - run.at(-1).createdAt <= w) run.push(n);
          else {
            flush();
            run = [n];
          }
        }
        flush();
      }
      const byType = {};
      for (const x of rows) byType[x.type] = (byType[x.type] || 0) + 1;
      return { rows: rows.sort((a, b) => b.copies - a.copies).slice(0, 200), groups: rows.length, byType };
    });
  },
});
