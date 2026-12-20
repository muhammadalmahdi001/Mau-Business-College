// B5-041: autonomous: stores one health snapshot per cohort per day (seven-day attendance, quiz average, classes held) so trends can be read back later.
import { autoUi } from '../../../core/kit.js';
const DEF = { hourFrom: 22 };
export default {
  id: 'cohort-health-snapshot',
  order: 351,
  group: 'autopilot3',
  codes: { 'B5-041': ['B', 'Cohort health snapshot: nightly stored attendance and quiz trend points'] },
  ui: autoUi('cohort-health-snapshot', {
    title: 'Cohort health snapshot',
    summary:
      'From the set hour each night (Nairobi time) every cohort with classes gets one snapshot: attendance % and quiz average over the last 7 days, classes held and enrolled count. Snapshots accumulate so week-on-week change can be read; they are never rewritten.',
    def: DEF,
    labels: { hourFrom: 'Take snapshot from hour' },
    rows: 'latest',
    cols: [
      { key: 'cohortId', label: 'Cohort' },
      { key: 'day', label: 'Day' },
      { key: 'attendancePct', label: 'Attendance % (7d)' },
      { key: 'quizPct', label: 'Quiz % (7d)' },
      { key: 'held', label: 'Classes (7d)' },
      { key: 'deltaAtt', label: 'Δ attendance vs previous' },
    ],
  }),
  init(ctx) {
    const S = () => ctx.db.t('b5_cohort_snap');
    const take = (co, day) => {
      const since = Date.now() - 7 * 86400000;
      const M = ctx.kit.matrix({ cohortId: co, since });
      let a = 0,
        n = 0;
      for (const s of M.sessions)
        for (const x of ctx.kit.attendanceOf(s.id)) {
          const st = ctx.kit.statusOf(x);
          if (ctx.kit.ATTENDED.includes(st)) {
            a++;
            n++;
          } else if (st === 'absent') n++;
        }
      const q = [];
      const ids = new Set(M.sessions.map(s => s.id));
      for (const t of ctx.db
        .t('quiz_attempts')
        .where(t => t.submittedAt && t.max > 0 && ids.has(t.sessionId)))
        q.push((100 * t.score) / t.max);
      return {
        cohortId: co,
        day,
        attendancePct: n ? Math.round((1000 * a) / n) / 10 : null,
        quizPct: q.length ? Math.round((10 * q.reduce((x, y) => x + y, 0)) / q.length) / 10 : null,
        held: M.sessions.length,
        enrolled: ctx.kit.cohortUserIds(co).length,
      };
    };
    const latest = () => {
      const out = [];
      for (const co of new Set(
        S()
          .all()
          .map(x => x.cohortId),
      )) {
        const l = S()
          .where(x => x.cohortId === co)
          .sort((a, b) => b.day.localeCompare(a.day));
        const prev = l[1];
        out.push({
          cohortId: co,
          day: l[0].day,
          attendancePct: l[0].attendancePct,
          quizPct: l[0].quizPct,
          held: l[0].held,
          deltaAtt:
            prev && prev.attendancePct !== null && l[0].attendancePct !== null
              ? Math.round(10 * (l[0].attendancePct - prev.attendancePct)) / 10
              : null,
        });
      }
      return out;
    };
    ctx.kit.auto('cohort-health-snapshot', DEF, {
      ranges: { hourFrom: '0..23' },
      title: 'Cohort health snapshot',
      every: [
        1800000,
        c => {
          if (ctx.kit.tz.parts(Date.now()).hh < c.hourFrom) return { skipped: 'too early' };
          const day = ctx.kit.tz.dayKey(Date.now());
          let made = 0;
          for (const co of new Set(
            ctx.db
              .t('classes')
              .all()
              .map(k => k.cohortId),
          )) {
            if (S().find(x => x.cohortId === co && x.day === day)) continue;
            S().insert(take(co, day));
            made++;
          }
          return { made, day };
        },
      ],
      extra: r => ({ latest: latest().filter(x => ctx.kit.canSeeCohort(r.user, x.cohortId)) }),
    });
    ctx.route('GET', '/api/v1/b5/cohort-snapshots', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      return {
        rows: S()
          .where(x => x.cohortId === b.cohortId)
          .sort((a, c) => a.day.localeCompare(c.day)),
      };
    });
  },
};
