// B4-038: alerts admins when a class's turnout is far below the roster and below the cohort's usual level.
import { autoUi } from '../../../core/kit.js';
const DEF = { minPct: 50, withinHours: 12 };
export default {
  id: 'low-turnout-escalation',
  order: 253,
  group: 'autopilot2',
  codes: {
    'B4-038': ['B', 'Low-turnout escalation: attendance far below roster and cohort norm → admin alert'],
  },
  ui: autoUi('low-turnout-escalation', {
    title: 'Low-turnout escalation',
    summary:
      'For classes ended within the window: attended ÷ roster. Below the minimum percentage AND at least 15 points under the cohort’s average for its other classes → one alert to admins and the lead. Needs 3+ earlier classes of that cohort as baseline.',
    def: DEF,
    labels: { minPct: 'Alert below (% of roster)', withinHours: 'Look back (hours)' },
    rows: 'recent',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'pct', label: 'Turnout %' },
      { key: 'baseline', label: 'Cohort average %' },
      { key: 'flagged', label: 'Flagged', fmt: 'bool' },
    ],
  }),
  init(ctx) {
    const { stats } = ctx.kit;
    const turn = s => {
      const roster = ctx.kit.rosterOf(s).filter(u => ctx.kit.user(u)?.role === 'student').length;
      const att = ctx.kit
        .attendanceOf(s.id)
        .filter(a => ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a))).length;
      return roster ? (100 * att) / roster : null;
    };
    const scan = c => {
      const out = [];
      for (const s of ctx.kit.sessionsWhere(
        s => s.status === 'ended' && s.actualEnd && Date.now() - s.actualEnd <= c.withinHours * 3600000,
      )) {
        const cl = ctx.kit.cls(s);
        const p = turn(s);
        if (p === null) continue;
        const others = ctx.kit
          .endedSessions({ cohortId: cl.cohortId })
          .filter(x => x.id !== s.id)
          .map(turn)
          .filter(v => v !== null);
        const base = others.length >= 3 ? stats.mean(others) : null;
        out.push({
          s,
          title: cl.title,
          pct: stats.round(p, 1),
          baseline: base === null ? null : stats.round(base, 1),
          flagged: base !== null && p < c.minPct && p <= base - 15,
        });
      }
      return out;
    };
    ctx.kit.auto('low-turnout-escalation', DEF, {
      ranges: { minPct: '1..100', withinHours: '1..168' },
      title: 'Low-turnout escalation',
      every: [
        600000,
        c => {
          let alerts = 0;
          for (const x of scan(c))
            if (
              x.flagged &&
              !ctx.kit.alert({
                kind: 'low_turnout',
                key: 'low_turnout:' + x.s.id,
                ttlMs: 24 * 3600000,
                severity: 'warn',
                sessionId: x.s.id,
                alsoAdmins: true,
                text: `${x.title}: turnout ${x.pct}% against a cohort average of ${x.baseline}%.`,
              }).duplicate
            )
              alerts++;
          return { alerts };
        },
      ],
      extra: (r, c) => ({
        recent: scan(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ s, ...x }) => x),
      }),
    });
  },
};
