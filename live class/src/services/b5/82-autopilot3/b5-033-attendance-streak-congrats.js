// B5-033: autonomous: students who reach 5, 10, 15 or 20 consecutive attended classes get one congratulation per milestone.
import { autoUi } from '../../../core/kit.js';
const DEF = { milestones: '5,10,15,20', recentHours: 36 };
export default {
  id: 'attendance-streak-congrats',
  order: 343,
  group: 'autopilot3',
  codes: { 'B5-033': ['B', 'Attendance streak congratulations at set milestones'] },
  ui: autoUi('attendance-streak-congrats', {
    title: 'Attendance streak congratulations',
    summary:
      'Counts each student’s current run of consecutive attended classes (excused classes are skipped, an absence resets it). When the class that just ended makes the run equal a milestone, the student is thanked once for that milestone.',
    def: DEF,
    labels: { milestones: 'Milestones (comma list)', recentHours: 'Only classes ended within (h)' },
    rows: 'upcoming',
    cols: [
      { key: 'name', label: 'Student' },
      { key: 'streak', label: 'Current streak' },
      { key: 'cohort', label: 'Cohort' },
    ],
  }),
  init(ctx) {
    const ms = c =>
      String(c.milestones)
        .split(',')
        .map(x => +x.trim())
        .filter(x => x > 0);
    const streaks = () => {
      const out = [];
      const cohorts = [
        ...new Set(
          ctx.db
            .t('classes')
            .all()
            .map(k => k.cohortId),
        ),
      ];
      for (const co of cohorts) {
        const M = ctx.kit.matrix({ cohortId: co });
        for (const u of M.students) {
          let n = 0;
          for (let i = M.sessions.length - 1; i >= 0; i--) {
            const st = M.status(M.sessions[i].id, u);
            if (st === 'excused' || st === null || st === 'pending_review') continue;
            if (ctx.kit.ATTENDED.includes(st)) n++;
            else break;
          }
          if (n)
            out.push({
              u,
              cohort: co,
              name: ctx.kit.userName(u),
              streak: n,
              lastEnd: M.sessions.at(-1)?.actualEnd || 0,
            });
        }
      }
      return out;
    };
    ctx.kit.auto('attendance-streak-congrats', DEF, {
      ranges: { recentHours: '1..720' },
      title: 'Attendance streak congratulations',
      every: [
        600000,
        c => {
          let sent = 0;
          const set = new Set(ms(c));
          for (const x of streaks())
            if (set.has(x.streak) && Date.now() - x.lastEnd <= c.recentHours * 3600000)
              sent += ctx.notify([x.u], {
                type: 'b5.streak',
                title: `${x.streak} classes in a row`,
                body: `You have attended ${x.streak} classes in a row in ${x.cohort}. Well done — keep it going.`,
                dedupeKey: `b5streak:${x.u}:${x.cohort}:${x.streak}`,
              }).length;
          return { sent };
        },
      ],
      extra: (r, c) => {
        const set = ms(c);
        return {
          upcoming: streaks()
            .filter(x => r.user.role === 'admin' || r.user.role === 'trainer')
            .filter(x => set.some(m => m - x.streak === 1))
            .map(({ u, lastEnd, ...x }) => x)
            .slice(0, 50),
        };
      },
    });
  },
};
