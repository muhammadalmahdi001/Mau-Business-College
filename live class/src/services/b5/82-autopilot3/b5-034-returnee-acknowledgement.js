// B5-034: autonomous: when a student returns after three or more missed classes in a row, the lead is told once so they can welcome them back.
import { autoUi } from '../../../core/kit.js';
const DEF = { minAbsences: 3, withinHours: 48 };
export default {
  id: 'returnee-acknowledgement',
  order: 344,
  group: 'autopilot3',
  codes: { 'B5-034': ['B', 'Returnee acknowledgement: lead told when a long-absent student comes back'] },
  ui: autoUi('returnee-acknowledgement', {
    title: 'Returnee acknowledgement',
    summary:
      'After a class ends, any student recorded as attending whose immediately preceding counted classes include at least the minimum run of absences is reported to the lead once, with the number of classes missed.',
    def: DEF,
    labels: { minAbsences: 'Absences in a row', withinHours: 'Class ended within (h)' },
    rows: 'recent',
    cols: [
      { key: 'name', label: 'Student' },
      { key: 'missed', label: 'Missed' },
      { key: 'title', label: 'Class' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const out = [];
      const now = Date.now();
      for (const s of ctx.kit.endedSessions({})) {
        if (!s.actualEnd || now - s.actualEnd > c.withinHours * 3600000) continue;
        const co = ctx.kit.cls(s).cohortId;
        const M = ctx.kit.matrix({ cohortId: co });
        const idx = M.sessions.findIndex(x => x.id === s.id);
        for (const u of M.students) {
          if (!ctx.kit.ATTENDED.includes(M.status(s.id, u))) continue;
          let run = 0;
          for (let i = idx - 1; i >= 0; i--) {
            const st = M.status(M.sessions[i].id, u);
            if (st === 'absent') run++;
            else if (st === 'excused' || st === null) continue;
            else break;
          }
          if (run >= c.minAbsences)
            out.push({ s, u, name: ctx.kit.userName(u), missed: run, title: ctx.kit.cls(s).title });
        }
      }
      return out;
    };
    ctx.kit.auto('returnee-acknowledgement', DEF, {
      ranges: { minAbsences: '1..30', withinHours: '1..720' },
      title: 'Returnee acknowledgement',
      every: [
        600000,
        c => {
          let sent = 0;
          for (const x of find(c))
            sent += ctx.notify([ctx.kit.leadIdOf(x.s)], {
              type: 'b5.returnee',
              title: 'A student is back',
              body: `${x.name} attended ${x.title} after missing ${x.missed} classes in a row. A quick welcome helps them stay.`,
              sessionId: x.s.id,
              dedupeKey: `b5ret:${x.s.id}:${x.u}`,
            }).length;
          return { sent };
        },
      ],
      extra: (r, c) => ({
        recent: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ s, u, ...x }) => x),
      }),
    });
  },
};
