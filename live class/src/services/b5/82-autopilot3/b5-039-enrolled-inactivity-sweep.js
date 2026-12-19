// B5-039: autonomous: students enrolled in a cohort that held classes recently, who attended none of them, are reported to admins once a week.
import { autoUi } from '../../../core/kit.js';
const DEF = { days: 14, minClasses: 2 };
export default {
  id: 'enrolled-inactivity-sweep',
  order: 349,
  group: 'autopilot3',
  codes: {
    'B5-039': [
      'B',
      'Enrolled-inactivity sweep: enrolled students with zero attendance across recent classes',
    ],
  },
  ui: autoUi('enrolled-inactivity-sweep', {
    title: 'Enrolled-inactivity sweep',
    summary:
      'Counts a cohort’s ended classes in the last N days; if there were at least the minimum, every enrolled student who attended none is listed. Admins get one alert per cohort per ISO week, naming up to 10 students.',
    def: DEF,
    labels: { days: 'Look back (days)', minClasses: 'Minimum classes held' },
    rows: 'inactive',
    cols: [
      { key: 'cohortId', label: 'Cohort' },
      { key: 'held', label: 'Classes held' },
      { key: 'count', label: 'Students with none' },
      { key: 'names', label: 'Names' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const since = Date.now() - c.days * 86400000,
        out = [];
      for (const co of new Set(
        ctx.db
          .t('classes')
          .all()
          .map(k => k.cohortId),
      )) {
        const M = ctx.kit.matrix({ cohortId: co, since });
        if (M.sessions.length < c.minClasses) continue;
        const roster = ctx.kit.cohortUserIds(co).filter(u => ctx.db.t('users').get(u)?.role === 'student');
        const none = roster.filter(u => !M.sessions.some(s => ctx.kit.ATTENDED.includes(M.status(s.id, u))));
        if (none.length)
          out.push({
            cohortId: co,
            held: M.sessions.length,
            count: none.length,
            names: none.slice(0, 10).map(ctx.kit.userName).join(', ') + (none.length > 10 ? '…' : ''),
          });
      }
      return out;
    };
    ctx.kit.auto('enrolled-inactivity-sweep', DEF, {
      ranges: { days: '3..180', minClasses: '1..100' },
      title: 'Enrolled-inactivity sweep',
      every: [
        6 * 3600000,
        c => {
          let n = 0;
          const wk = ctx.kit.tz.weekKey(Date.now());
          for (const x of find(c)) {
            const a = ctx.kit.alert({
              kind: 'cohort.inactive_students',
              severity: 'info',
              key: `b5inact:${x.cohortId}:${wk}`,
              ttlMs: 7 * 86400000,
              text: `${x.count} enrolled student(s) in ${x.cohortId} attended none of the ${x.held} classes in the last ${c.days} days: ${x.names}.`,
            });
            if (!a.duplicate) n++;
          }
          return { alerted: n, week: wk };
        },
      ],
      extra: (r, c) => ({
        inactive:
          r.user.role === 'admin' ? find(c) : find(c).filter(x => ctx.kit.canSeeCohort(r.user, x.cohortId)),
      }),
    });
  },
};
