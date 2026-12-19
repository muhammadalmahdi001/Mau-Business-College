// B4-035: every morning (Nairobi time) each lead gets one notification listing that day's classes in time order.
import { autoUi } from '../../../core/kit.js';
const DEF = { hour: 6 };
export default {
  id: 'trainer-daily-briefing',
  order: 250,
  group: 'autopilot2',
  codes: {
    'B4-035': ['B', 'Trainer daily briefing: today’s classes in time order, once per trainer per day'],
  },
  ui: autoUi('trainer-daily-briefing', {
    title: 'Trainer daily briefing',
    summary:
      'From the configured hour (Nairobi time) the engine sends each lead one notification with today’s classes (time, class, cohort, status). One per trainer per day (dedupe key), so reruns never double-send. Complements the weekly digest.',
    def: DEF,
    labels: { hour: 'Send from hour (0–23, Nairobi)' },
    rows: 'today',
    cols: [
      { key: 'time', label: 'Time' },
      { key: 'title', label: 'Class' },
      { key: 'cohortId', label: 'Cohort' },
      { key: 'status', label: 'Status' },
    ],
  }),
  init(ctx) {
    const { tz } = ctx.kit;
    const today = () => {
      const day = tz.dayKey(Date.now());
      return {
        day,
        list: ctx.kit
          .sessionsWhere(
            s =>
              ['scheduled', 'open', 'live', 'paused'].includes(s.status) && tz.dayKey(s.plannedStart) === day,
          )
          .sort((a, b) => a.plannedStart - b.plannedStart),
      };
    };
    ctx.kit.auto('trainer-daily-briefing', DEF, {
      ranges: { hour: '0..23' },
      title: 'Trainer daily briefing',
      every: [
        300000,
        c => {
          if (tz.parts(Date.now()).hh < c.hour) return { skipped: 'before_hour' };
          const { day, list } = today();
          const by = new Map();
          for (const s of list)
            (by.get(ctx.kit.leadIdOf(s)) || by.set(ctx.kit.leadIdOf(s), []).get(ctx.kit.leadIdOf(s))).push(s);
          let sent = 0;
          for (const [lead, ss] of by) {
            const n = ctx.notify([lead], {
              type: 'b4.briefing',
              title: `Today: ${ss.length} class${ss.length > 1 ? 'es' : ''}`,
              body: ss
                .map(s => `${tz.hhmm(s.plannedStart)} ${ctx.kit.cls(s).title} (${ctx.kit.cls(s).cohortId})`)
                .join('; '),
              dedupeKey: `b4brief:${day}:${lead}`,
            });
            sent += n.length;
          }
          return { sent, day };
        },
      ],
      extra: r => ({
        today: today()
          .list.filter(s => ctx.kit.mineOrAdmin(r, s))
          .map(s => ({
            time: tz.hhmm(s.plannedStart),
            title: ctx.kit.cls(s).title,
            cohortId: ctx.kit.cls(s).cohortId,
            status: s.status,
          })),
      }),
    });
  },
};
