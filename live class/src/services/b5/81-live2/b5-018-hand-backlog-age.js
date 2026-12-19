// B5-018: how long raised hands have waited, with the oldest and any beyond a limit.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'hand-backlog-age',
  code: 'B5-018',
  group: 'live2',
  scope: 'session',
  order: 323,
  who: ['staff'],
  name: 'Raised-hand backlog age: who has waited longest',
  summary:
    'Reads the live hand queue and reports each waiting time in minutes, the oldest wait and how many exceed the limit (default 3 minutes). Complements the fairness ordering by showing plain waiting time.',
  actions: [
    get(
      'Backlog',
      '/api/v1/sessions/:sid/b5/hand-backlog',
      tbl('rows', 'name|Student', 'waitMin|Waiting (min)', 'over|Over limit|bool'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b5/hand-backlog', { need: 'staff' }, r => {
      const limit = Math.max(1, Number(r.query.limit) || 3);
      const now = Date.now();
      const q = ctx.sstate(r.session.id, 'hands', { queue: [] }).queue;
      const rows = q
        .map(h => {
          const w = Math.round((now - h.ts) / 600) / 100;
          return { name: h.name, waitMin: w, over: w >= limit };
        })
        .sort((a, b) => b.waitMin - a.waitMin);
      return {
        rows,
        waiting: rows.length,
        oldestMin: rows[0]?.waitMin ?? 0,
        overLimit: rows.filter(x => x.over).length,
        limit,
      };
    });
  },
});
