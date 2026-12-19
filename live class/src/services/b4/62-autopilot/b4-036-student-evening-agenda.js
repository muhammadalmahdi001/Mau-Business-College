// B4-036: each evening students get one notification listing tomorrow's classes with start time and number of published materials.
import { autoUi } from '../../../core/kit.js';
const DEF = { hour: 18 };
export default {
  id: 'student-evening-agenda',
  order: 251,
  group: 'autopilot2',
  codes: {
    'B4-036': [
      'B',
      'Student evening agenda: tomorrow’s classes and material counts, once per student per day',
    ],
  },
  ui: autoUi('student-evening-agenda', {
    title: 'Student evening agenda',
    summary:
      'From the configured hour (Nairobi), every student of a cohort with a class tomorrow gets one notification: time, class title and how many materials are published. Cancelled classes are omitted. Idempotent per student per day.',
    def: DEF,
    labels: { hour: 'Send from hour (0–23, Nairobi)' },
    rows: 'tomorrow',
    cols: [
      { key: 'time', label: 'Time' },
      { key: 'title', label: 'Class' },
      { key: 'cohortId', label: 'Cohort' },
      { key: 'materials', label: 'Materials' },
    ],
    who: ['trainer', 'admin'],
  }),
  init(ctx) {
    const { tz, DAY } = ctx.kit;
    const tom = () => {
      const day = tz.dayKey(Date.now() + DAY);
      return {
        day,
        list: ctx.kit
          .sessionsWhere(s => ['scheduled', 'open'].includes(s.status) && tz.dayKey(s.plannedStart) === day)
          .sort((a, b) => a.plannedStart - b.plannedStart),
      };
    };
    const mat = s => ctx.db.t('materials').count(m => m.sessionId === s.id && m.status === 'published');
    ctx.kit.auto('student-evening-agenda', DEF, {
      ranges: { hour: '0..23' },
      title: 'Student evening agenda',
      every: [
        300000,
        c => {
          if (tz.parts(Date.now()).hh < c.hour) return { skipped: 'before_hour' };
          const { day, list } = tom();
          const by = new Map();
          for (const s of list)
            for (const u of ctx.kit.cohortUserIds(ctx.kit.cls(s).cohortId))
              if (ctx.kit.user(u)?.role === 'student') (by.get(u) || by.set(u, []).get(u)).push(s);
          let sent = 0;
          for (const [u, ss] of by)
            sent += ctx.notify([u], {
              type: 'b4.evening',
              title: `Tomorrow: ${ss.length} class${ss.length > 1 ? 'es' : ''}`,
              body: ss
                .map(s => `${tz.hhmm(s.plannedStart)} ${ctx.kit.cls(s).title} (${mat(s)} materials)`)
                .join('; '),
              dedupeKey: `b4eve:${day}:${u}`,
            }).length;
          return { sent, day };
        },
      ],
      extra: r => ({
        tomorrow: tom()
          .list.filter(s => ctx.kit.mineOrAdmin(r, s))
          .map(s => ({
            time: tz.hhmm(s.plannedStart),
            title: ctx.kit.cls(s).title,
            cohortId: ctx.kit.cls(s).cohortId,
            materials: mat(s),
          })),
      }),
    });
  },
};
