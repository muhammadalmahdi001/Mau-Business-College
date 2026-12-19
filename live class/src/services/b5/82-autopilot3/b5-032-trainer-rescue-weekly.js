// B5-032: autonomous: each Monday-onward, once per ISO week, every trainer gets their cohorts' highest rescue-index students (B5-009 scoring).
import { autoUi } from '../../../core/kit.js';
const DEF = { minScore: 30, perCohort: 5, hourFrom: 7 };
export default {
  id: 'trainer-rescue-weekly',
  order: 342,
  group: 'autopilot3',
  codes: { 'B5-032': ['B', 'Trainer rescue digest: weekly list of the students most in need of contact'] },
  ui: autoUi('trainer-rescue-weekly', {
    title: 'Trainer rescue digest',
    summary:
      'Once per ISO week per trainer (from the set hour, Nairobi time): for each cohort they teach, the top students whose rescue score (absence run, attendance shortfall, falling quizzes, lateness) is at or above the minimum. No digest is sent when nobody qualifies.',
    def: DEF,
    labels: { minScore: 'Minimum score', perCohort: 'Students per cohort', hourFrom: 'Send from hour' },
    rows: 'preview',
    cols: [
      { key: 'trainer', label: 'Trainer' },
      { key: 'cohort', label: 'Cohort' },
      { key: 'students', label: 'Students' },
    ],
  }),
  init(ctx) {
    const build = c => {
      const out = [];
      for (const t of ctx.db.t('users').where(u => u.role === 'trainer' && u.active)) {
        const cohorts = [
          ...new Set(
            ctx.db
              .t('classes')
              .where(k => k.leadId === t.id || k.coIds.includes(t.id))
              .map(k => k.cohortId),
          ),
        ];
        for (const co of cohorts) {
          const rows = (ctx.b3.b5rescue?.(co) || []).filter(x => x.score >= c.minScore).slice(0, c.perCohort);
          if (rows.length)
            out.push({
              trainer: t.name,
              trainerId: t.id,
              cohort: co,
              rows,
              students: rows.map(x => `${x.name} (${x.score})`).join(', '),
            });
        }
      }
      return out;
    };
    ctx.kit.auto('trainer-rescue-weekly', DEF, {
      ranges: { minScore: '1..100', perCohort: '1..20', hourFrom: '0..23' },
      title: 'Trainer rescue digest',
      every: [
        3600000,
        c => {
          if (ctx.kit.tz.parts(Date.now()).hh < c.hourFrom) return { skipped: 'too early' };
          const wk = ctx.kit.tz.weekKey(Date.now());
          const by = new Map();
          for (const x of build(c)) (by.get(x.trainerId) || by.set(x.trainerId, []).get(x.trainerId)).push(x);
          let sent = 0;
          for (const [id, l] of by)
            sent += ctx.notify([id], {
              type: 'b5.rescue_weekly',
              title: 'Students who need contact this week',
              body: l.map(x => `${x.cohort}: ${x.students}`).join(' • '),
              dedupeKey: `b5resc:${id}:${wk}`,
            }).length;
          return { sent, week: wk };
        },
      ],
      extra: (r, c) => ({
        preview: build(c)
          .filter(x => r.user.role === 'admin' || x.trainerId === r.user.id)
          .map(({ rows, trainerId, ...x }) => x),
      }),
    });
  },
};
