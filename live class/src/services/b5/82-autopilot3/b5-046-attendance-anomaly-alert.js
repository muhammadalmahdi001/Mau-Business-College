// B5-046: autonomous: after a class ends, attendance far below the cohort's own norm (outside 3-sigma limits) raises one alert to the lead and admins.
import { autoUi } from '../../../core/kit.js';
const DEF = { withinHours: 12, minCounted: 5 };
export default {
  id: 'attendance-anomaly-alert',
  order: 356,
  group: 'autopilot3',
  codes: { 'B5-046': ['B', 'Attendance anomaly alert: ended class below the cohort 3-sigma lower limit'] },
  ui: autoUi('attendance-anomaly-alert', {
    title: 'Attendance anomaly alert',
    summary:
      'For classes that ended recently: the cohort’s normal attendance rate comes from its earlier classes; this class’s rate is compared with p − 3·√(p(1−p)/n). Below the limit means something unusual happened (a clash, an outage, a holiday) and one alert is raised.',
    def: DEF,
    labels: { withinHours: 'Ended within (h)', minCounted: 'Min counted students' },
    rows: 'flagged',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'pct', label: 'Rate %' },
      { key: 'normPct', label: 'Cohort norm %' },
      { key: 'limitPct', label: 'Lower limit %' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const now = Date.now(),
        out = [];
      for (const s of ctx.kit.endedSessions({})) {
        if (!s.actualEnd || now - s.actualEnd > c.withinHours * 3600000) continue;
        const co = ctx.kit.cls(s).cohortId;
        let A = 0,
          N = 0;
        for (const p of ctx.kit.endedSessions({ cohortId: co })) {
          if (p.id === s.id || (p.actualStart || p.plannedStart) >= (s.actualStart || s.plannedStart))
            continue;
          for (const a of ctx.kit.attendanceOf(p.id)) {
            const st = ctx.kit.statusOf(a);
            if (ctx.kit.ATTENDED.includes(st)) {
              A++;
              N++;
            } else if (st === 'absent') N++;
          }
        }
        if (N < 20) continue;
        const st = ctx.kit
          .attendanceOf(s.id)
          .map(a => ctx.kit.statusOf(a))
          .filter(x => ctx.kit.COUNTED.includes(x));
        if (st.length < c.minCounted) continue;
        const p = A / N,
          x = st.filter(v => ctx.kit.ATTENDED.includes(v)).length / st.length,
          lim = Math.max(0, p - 3 * Math.sqrt((p * (1 - p)) / st.length));
        if (x < lim)
          out.push({
            s,
            title: ctx.kit.cls(s).title,
            pct: Math.round(1000 * x) / 10,
            normPct: Math.round(1000 * p) / 10,
            limitPct: Math.round(1000 * lim) / 10,
          });
      }
      return out;
    };
    ctx.kit.auto('attendance-anomaly-alert', DEF, {
      ranges: { withinHours: '1..168', minCounted: '2..500' },
      title: 'Attendance anomaly alert',
      every: [
        600000,
        c => {
          let n = 0;
          for (const x of find(c)) {
            const a = ctx.kit.alert({
              kind: 'attendance.anomaly',
              severity: 'warn',
              sessionId: x.s.id,
              key: 'b5anom:' + x.s.id,
              ttlMs: 7 * 86400000,
              alsoAdmins: true,
              text: `“${x.title}” attendance was ${x.pct}%, below the ${x.limitPct}% lower limit for this cohort (norm ${x.normPct}%).`,
            });
            if (!a.duplicate) n++;
          }
          return { alerted: n };
        },
      ],
      extra: (r, c) => ({
        flagged: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ s, ...x }) => x),
      }),
    });
  },
};
