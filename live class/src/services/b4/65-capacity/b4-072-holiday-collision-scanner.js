// B4-072: finds upcoming classes scheduled on public holidays and alerts the lead and admins once per class.
import { autoUi } from '../../../core/kit.js';
const DEF = { daysAhead: 45 };
export default {
  id: 'holiday-collision-scanner',
  order: 304,
  group: 'capacity',
  codes: {
    'B4-072': ['B', 'Holiday collision scanner: upcoming classes on public holidays → one alert each'],
  },
  ui: autoUi('holiday-collision-scanner', {
    title: 'Holiday collision scanner',
    summary:
      'Scans scheduled and open classes in the next N days against the holiday calendar (B3-031, including admin-added holidays). Each collision raises one alert to the lead and admins naming the holiday; reschedule with the free-slot finder.',
    def: DEF,
    labels: { daysAhead: 'Look ahead (days)' },
    rows: 'collisions',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'plannedStart', label: 'Planned', fmt: 'time' },
      { key: 'holiday', label: 'Holiday' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const hol = ctx.b3?.holidays;
      if (!hol) return [];
      const out = [];
      for (const s of ctx.kit.sessionsWhere(
        s =>
          ['scheduled', 'open'].includes(s.status) &&
          s.plannedStart > Date.now() &&
          s.plannedStart - Date.now() <= c.daysAhead * 86400000,
      )) {
        const h = hol.isHoliday(s.plannedStart);
        if (h)
          out.push({
            s,
            title: ctx.kit.cls(s).title,
            plannedStart: s.plannedStart,
            holiday: typeof h === 'object' ? h.name || 'holiday' : 'holiday',
          });
      }
      return out;
    };
    ctx.kit.auto('holiday-collision-scanner', DEF, {
      ranges: { daysAhead: '1..365' },
      title: 'Holiday collision scanner',
      every: [
        3600000,
        c => {
          let alerts = 0;
          for (const x of find(c))
            if (
              !ctx.kit.alert({
                kind: 'holiday_collision',
                key: 'hol:' + x.s.id,
                ttlMs: 7 * 86400000,
                severity: 'warn',
                sessionId: x.s.id,
                alsoAdmins: true,
                text: `${x.title} is scheduled on a public holiday (${x.holiday}).`,
              }).duplicate
            )
              alerts++;
          return { alerts };
        },
      ],
      extra: (r, c) => ({
        collisions: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ s, ...x }) => x),
      }),
    });
  },
};
