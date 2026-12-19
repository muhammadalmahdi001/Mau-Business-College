// B4-059: every Sunday evening each student gets one digest: last week's attendance, quiz average and next week's classes.
import { autoUi } from '../../../core/kit.js';
const DEF = { hour: 18 };
export default {
  id: 'student-weekly-digest',
  order: 284,
  group: 'support',
  codes: {
    'B4-059': [
      'B',
      'Student weekly digest: attended/missed, quiz average and next week’s class count, once per ISO week',
    ],
  },
  ui: autoUi('student-weekly-digest', {
    title: 'Student weekly digest',
    summary:
      'On Sundays from the configured hour (Nairobi), each student receives one notification with classes attended and missed this week, their quiz average this week and the number of classes next week. One per student per ISO week (dedupe key).',
    def: DEF,
    labels: { hour: 'Send from hour (0–23, Nairobi)' },
    rows: 'preview',
    cols: [
      { key: 'week', label: 'Week' },
      { key: 'students', label: 'Students with a digest' },
    ],
    who: ['admin'],
  }),
  init(ctx) {
    const { tz, DAY } = ctx.kit;
    const build = (u, wk) => {
      let att = 0,
        miss = 0,
        up = 0;
      const sc = [];
      for (const v of ctx.kit.visibleSessions(ctx.kit.user(u))) {
        const s = ctx.db.t('sessions').get(v.id);
        if (!s) continue;
        const w = tz.weekKey(s.plannedStart);
        if (w === wk && s.status === 'ended') {
          const a = ctx.kit.attendanceOf(s.id).find(x => x.userId === u);
          const st = a ? ctx.kit.statusOf(a) : null;
          if (ctx.kit.ATTENDED.includes(st)) att++;
          else if (st === 'absent') miss++;
        }
        if (w === tz.weekKey(Date.now() + 7 * DAY) && ['scheduled', 'open'].includes(s.status)) up++;
      }
      for (const a of ctx.db
        .t('quiz_attempts')
        .where(a => a.userId === u && a.submittedAt && a.max > 0 && tz.weekKey(a.submittedAt) === wk))
        sc.push((100 * a.score) / a.max);
      return {
        att,
        miss,
        up,
        quiz: sc.length ? Math.round(sc.reduce((x, y) => x + y, 0) / sc.length) : null,
      };
    };
    const studs = () => ctx.db.t('users').where(u => u.role === 'student' && u.active);
    ctx.kit.auto('student-weekly-digest', DEF, {
      ranges: { hour: '0..23' },
      title: 'Student weekly digest',
      every: [
        900000,
        c => {
          const p = tz.parts(Date.now());
          if (p.wd !== 0 || p.hh < c.hour) return { skipped: 'not_sunday_or_early' };
          const wk = tz.weekKey(Date.now());
          let sent = 0;
          for (const u of studs()) {
            const d = build(u.id, wk);
            if (!d.att && !d.miss && !d.up) continue;
            sent += ctx.notify([u.id], {
              type: 'b4.weekly_digest',
              title: 'Your week in class',
              body: `Attended ${d.att}, missed ${d.miss}${d.quiz !== null ? `, quiz average ${d.quiz}%` : ''}; ${d.up} class(es) next week.`,
              dedupeKey: `b4wk:${wk}:${u.id}`,
            }).length;
          }
          return { sent, week: wk };
        },
      ],
      extra: () => ({
        preview: [
          {
            week: tz.weekKey(Date.now()),
            students: studs().filter(u => {
              const d = build(u.id, tz.weekKey(Date.now()));
              return d.att || d.miss || d.up;
            }).length,
          },
        ],
      }),
    });
  },
};
