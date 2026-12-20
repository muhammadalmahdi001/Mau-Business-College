// B3-053: automatically flags students whose attendance over the last N classes is below a threshold; alerts the trainers and sends the student a private nudge.
import { autoUi } from '../../../core/kit.js';
const DEF = { window: 6, minClasses: 3, thresholdPct: 70, notifyStudents: true };
export default {
  id: 'at-risk-detector',
  order: 131,
  group: 'attendance',
  codes: {
    'B3-053': [
      'B',
      'At-risk detector: rolling attendance rate below threshold → trainer alert + private student nudge',
    ],
  },
  ui: autoUi('at-risk-detector', {
    title: 'At-risk detector',
    summary:
      "Rate = attended ÷ (attended + absent) over the last N ended classes of each cohort (excused and pending review excluded). Needs a minimum number of counted classes. Alerts name students only to the cohort's trainers.",
    def: DEF,
    labels: {
      window: 'Last N classes',
      minClasses: 'Minimum counted classes',
      thresholdPct: 'Threshold %',
      notifyStudents: 'Nudge the student',
    },
    rows: 'atRisk',
    cols: [
      { key: 'cohortId', label: 'Cohort' },
      { key: 'name', label: 'Student' },
      { key: 'pct', label: 'Rate', fmt: 'pct' },
      { key: 'counted', label: 'Classes' },
    ],
  }),
  init(ctx) {
    const scan = c => {
      const out = [];
      for (const cohortId of new Set(
        ctx.db
          .t('classes')
          .all()
          .map(x => x.cohortId),
      )) {
        const M = ctx.kit.matrix({ cohortId });
        const last = M.sessions.slice(-c.window);
        if (last.length < c.minClasses) continue;
        for (const uid of M.students) {
          const r = M.rate(uid, last);
          if (r.counted >= c.minClasses && r.pct < c.thresholdPct)
            out.push({
              cohortId,
              userId: uid,
              name: ctx.kit.userName(uid),
              pct: r.pct,
              counted: r.counted,
              lastSid: last[last.length - 1].id,
              sessions: last,
            });
        }
      }
      return out;
    };
    ctx.kit.auto('at-risk-detector', DEF, {
      ranges: { window: '2..30', minClasses: '2..30', thresholdPct: '1..100' },
      title: 'At-risk detector',
      every: [
        3600000,
        c => {
          let alerts = 0,
            nudges = 0;
          const by = new Map();
          for (const x of scan(c)) (by.get(x.cohortId) || by.set(x.cohortId, []).get(x.cohortId)).push(x);
          for (const [cohortId, list] of by) {
            const s = list[0].sessions[list[0].sessions.length - 1];
            const al = ctx.kit.alert({
              kind: 'attendance.at_risk',
              key: `risk:${cohortId}:${s.id}`,
              severity: 'warn',
              audience: [
                ...new Set(
                  ctx.kit
                    .sessionsWhere((x, cl) => cl.cohortId === cohortId)
                    .flatMap(x => ctx.kit.staffIdsOf(x)),
                ),
              ],
              ttlMs: 7 * 86400000,
              text: `${list.length} student(s) in ${cohortId} below ${c.thresholdPct}% attendance: ${list
                .slice(0, 8)
                .map(x => `${x.name} ${x.pct}%`)
                .join(', ')}`,
            });
            if (!al.duplicate) alerts++;
            if (c.notifyStudents)
              for (const x of list)
                nudges += ctx.notify([x.userId], {
                  type: 'attendance.at_risk',
                  title: 'Your attendance needs attention',
                  body: `Your attendance over the last ${c.window} classes is ${x.pct}%. Please speak to your trainer if something is getting in the way.`,
                  dedupeKey: `riskn:${x.userId}:${x.lastSid}`,
                }).length;
          }
          return { alerts, nudges };
        },
      ],
      extra: (r, c) => ({
        atRisk: scan(c)
          .filter(x => ctx.kit.canSeeCohort(r.user, x.cohortId))
          .map(({ sessions, ...x }) => x),
      }),
    });
  },
};
