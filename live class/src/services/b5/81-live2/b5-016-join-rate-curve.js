// B5-016: cumulative share of the roster that had joined by +0, +5, +10, +15, +20 and +30 minutes after the start.
import { svc, get, tbl } from '../../../lib/b5.js';
export default svc({
  id: 'join-rate-curve',
  code: 'B5-016',
  group: 'live2',
  scope: 'session',
  order: 321,
  who: ['staff'],
  name: 'Join-rate curve: cumulative joins by minutes after start',
  summary:
    'Uses each student’s first join time against the class start (actual start, else planned). Shows how fast the room fills, so a lead can decide how long to wait before beginning the main content.',
  actions: [
    get(
      'Curve',
      '/api/v1/sessions/:sid/b5/join-curve',
      tbl('rows', 'atMin|By minute', 'joined|Joined', 'pct|% of roster'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b5/join-curve', { need: 'staff' }, r => {
      const s = r.session;
      const t0 = s.actualStart || s.plannedStart;
      const roster = ctx.kit.rosterOf(s).filter(u => ctx.db.t('users').get(u)?.role === 'student').length;
      const first = new Map();
      for (const m of ctx.kit.membersOf(s.id, m => m.role === 'student' && m.joinedAt))
        first.set(m.userId, Math.min(first.get(m.userId) ?? Infinity, m.joinedAt));
      const offs = [...first.values()].map(t => (t - t0) / 60000);
      return {
        roster,
        joinedEver: offs.length,
        rows: [0, 5, 10, 15, 20, 30].map(x => {
          const n = offs.filter(o => o <= x).length;
          return { atMin: x, joined: n, pct: roster ? Math.round((1000 * n) / roster) / 10 : null };
        }),
      };
    });
  },
});
