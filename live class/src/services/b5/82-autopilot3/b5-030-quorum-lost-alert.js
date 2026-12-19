// B5-030: autonomous: a live class well past its start with far fewer active students than rostered raises one alert (possible outage, wrong link or clash).
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 15, belowPct: 40, minRoster: 5 };
export default {
  id: 'quorum-lost-alert',
  order: 340,
  group: 'autopilot3',
  codes: { 'B5-030': ['B', 'Quorum-lost alert: live class far below its roster after N minutes'] },
  ui: autoUi('quorum-lost-alert', {
    title: 'Quorum-lost alert',
    summary:
      'Every minute: a live class started more than N minutes ago whose active students are under the threshold share of a roster of at least the minimum size raises one staff alert per class (not repeated for an hour).',
    def: DEF,
    labels: {
      afterMin: 'Minutes after start',
      belowPct: 'Alert below % of roster',
      minRoster: 'Minimum roster size',
    },
    rows: 'below',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'active', label: 'Active' },
      { key: 'roster', label: 'Roster' },
      { key: 'pct', label: '%' },
    ],
  }),
  init(ctx) {
    const scan = c => {
      const now = Date.now();
      const out = [];
      for (const s of ctx.kit.sessionsWhere(
        s => s.status === 'live' && s.actualStart && now - s.actualStart >= c.afterMin * 60000,
      )) {
        const roster = ctx.kit.rosterOf(s).filter(u => ctx.db.t('users').get(u)?.role === 'student').length;
        if (roster < c.minRoster) continue;
        const active = ctx.kit.membersOf(s.id, m => m.role === 'student' && m.state === 'active').length;
        const pct = Math.round((1000 * active) / roster) / 10;
        if (pct < c.belowPct) out.push({ s, title: ctx.kit.cls(s).title, active, roster, pct });
      }
      return out;
    };
    ctx.kit.auto('quorum-lost-alert', DEF, {
      ranges: { afterMin: '1..240', belowPct: '1..100', minRoster: '1..500' },
      title: 'Quorum-lost alert',
      every: [
        60000,
        c => {
          let n = 0;
          for (const x of scan(c)) {
            const a = ctx.kit.alert({
              kind: 'quorum.lost',
              severity: 'warn',
              sessionId: x.s.id,
              key: 'b5quorum:' + x.s.id,
              ttlMs: 60 * 60000,
              alsoAdmins: true,
              text: `Only ${x.active} of ${x.roster} students (${x.pct}%) are in “${x.title}” ${c.afterMin}+ minutes after the start.`,
            });
            if (!a.duplicate) n++;
          }
          return { alerted: n };
        },
      ],
      extra: (r, c) => ({
        below: scan(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ s, ...x }) => x),
      }),
    });
  },
};
