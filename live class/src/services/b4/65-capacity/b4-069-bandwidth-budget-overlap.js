// B4-069: for upcoming classes, adds up the media streams of overlapping mesh classes and compares the total with a bandwidth budget.
import { svc, get, tbl, F } from '../../../lib/b4.js';
export default svc({
  id: 'bandwidth-budget-overlap',
  code: 'B4-069',
  group: 'capacity',
  order: 301,
  who: ['admin'],
  st: 'P',
  limit:
    'assumes every participant sends one stream to every other (full mesh) at the stated bitrate; real clients adapt bitrate and the roster is used as attendee count',
  name: 'Bandwidth budget for overlapping classes (full-mesh stream count × bitrate)',
  summary:
    'Each upcoming class with n people (roster + lead) carries n×(n−1) peer streams. Overlapping classes are swept in time; the total streams × the bitrate per stream gives Mbps, compared with the budget you enter (for example your campus uplink). Windows over budget are listed.',
  actions: [
    get(
      'Plan',
      '/api/v1/b4/capacity/bandwidth-budget',
      tbl(
        'windows',
        'from|From|time',
        'to|To|time',
        'classes|Classes',
        'streams|Streams',
        'mbps|Mbps',
        'over|Over budget|bool',
      ),
      {
        fields: [
          F.num('days', 'Days ahead', 14),
          F.num('kbps', 'Kbps per stream', 250),
          F.num('budgetMbps', 'Budget (Mbps)', 100),
        ],
      },
    ),
  ],
  init(ctx) {
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/capacity/bandwidth-budget', { need: 'admin' }, r => {
      const b = ctx.validate(r.query, {
        days: 'int:1..90?',
        kbps: 'num:10..10000?',
        budgetMbps: 'num:1..100000?',
      });
      const kb = b.kbps || 250,
        bud = b.budgetMbps || 100;
      const end = Date.now() + (b.days || 14) * 86400000;
      const ss = ctx.kit.sessionsWhere(
        s =>
          ['scheduled', 'open'].includes(s.status) && s.plannedStart >= Date.now() && s.plannedStart <= end,
      );
      const ev = [];
      for (const s of ss) {
        const n = ctx.kit.rosterOf(s).filter(u => ctx.kit.user(u)?.role === 'student').length + 1;
        ev.push([s.plannedStart, n * (n - 1), 1], [s.plannedEnd, -n * (n - 1), -1]);
      }
      ev.sort((a, c) => a[0] - c[0] || a[1] - c[1]);
      let st = 0,
        cl = 0;
      const win = [];
      for (let i = 0; i < ev.length - 1; i++) {
        st += ev[i][1];
        cl += ev[i][2];
        if (ev[i + 1][0] > ev[i][0] && st > 0) {
          const mbps = stats.round((st * kb) / 1000, 1);
          win.push({ from: ev[i][0], to: ev[i + 1][0], classes: cl, streams: st, mbps, over: mbps > bud });
        }
      }
      return {
        classesPlanned: ss.length,
        peakMbps: win.length ? Math.max(...win.map(w => w.mbps)) : 0,
        windows: win.filter(w => w.over || w.classes > 1).slice(0, 60),
      };
    });
  },
});
