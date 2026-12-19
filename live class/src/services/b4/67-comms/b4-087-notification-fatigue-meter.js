// B4-087: finds people who receive a lot and read little, and recommends digest mode.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'notification-fatigue-meter',
  code: 'B4-087',
  group: 'comms2',
  order: 332,
  who: ['admin'],
  name: 'Notification fatigue meter: heavy receivers who leave most unread',
  summary:
    'Over the last 7 days: notifications per person and the share still unread. Fatigued = 40+ received, or 15+ received with 80%+ unread. Lists the worst 25 with the top notification type so noisy sources can be tuned or digest mode suggested.',
  actions: [
    get(
      'Measure',
      '/api/v1/b4/comms/fatigue',
      tbl(
        'people',
        'name|Person',
        'role|Role',
        'received|Received (7 d)',
        'unreadPct|Unread|pct',
        'topType|Top type',
        'advice|Advice',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/comms/fatigue', { need: 'admin' }, r => {
      const since = Date.now() - 7 * 86400000;
      const by = new Map();
      for (const n of ctx.db.t('notifications').where(n => n.createdAt >= since)) {
        const e = by.get(n.userId) || { n: 0, unread: 0, t: new Map() };
        e.n++;
        if (!n.read) e.unread++;
        e.t.set(n.type, (e.t.get(n.type) || 0) + 1);
        by.set(n.userId, e);
      }
      const rows = [...by].map(([u, e]) => {
        const up = stats.pct(e.unread, e.n);
        const fat = e.n >= 40 || (e.n >= 15 && up >= 80);
        return {
          name: ctx.kit.userName(u),
          role: ctx.kit.user(u)?.role,
          received: e.n,
          unreadPct: up,
          topType: [...e.t].sort((a, c) => c[1] - a[1])[0][0],
          fatigued: fat,
          advice: fat ? 'suggest daily digest' : 'OK',
        };
      });
      return {
        fatigued: rows.filter(x => x.fatigued).length,
        people: rows.sort((a, c) => c.received - a.received).slice(0, 25),
      };
    });
  },
});
