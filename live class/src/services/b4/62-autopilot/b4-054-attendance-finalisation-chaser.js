// B4-054: nudges the lead when attendance rows of an ended class are still not final after N hours.
import { autoUi } from '../../../core/kit.js';
const DEF = { afterHours: 24 };
export default {
  id: 'attendance-finalisation-chaser',
  order: 269,
  group: 'autopilot2',
  codes: {
    'B4-054': [
      'B',
      'Attendance finalisation chaser: ended classes with non-final attendance after N hours → lead reminded',
    ],
  },
  ui: autoUi('attendance-finalisation-chaser', {
    title: 'Attendance finalisation chaser',
    summary:
      'Ended classes older than the configured hours that still have attendance records not in the final state (typically pending review) trigger one reminder to the lead with the count. Auto-approval (B3-024) clears clean ones; this chases the rest.',
    def: DEF,
    labels: { afterHours: 'Remind after (hours)' },
    rows: 'open',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'notFinal', label: 'Records not final' },
      { key: 'ageH', label: 'Age (h)' },
    ],
  }),
  init(ctx) {
    const find = c => {
      const out = [];
      for (const s of ctx.kit.sessionsWhere(
        s => s.status === 'ended' && s.actualEnd && Date.now() - s.actualEnd >= c.afterHours * 3600000,
      )) {
        const n = ctx.kit.attendanceOf(s.id).filter(a => a.state !== 'final').length;
        if (n)
          out.push({
            s,
            title: ctx.kit.cls(s).title,
            notFinal: n,
            ageH: Math.round((Date.now() - s.actualEnd) / 360000) / 10,
          });
      }
      return out;
    };
    ctx.kit.auto('attendance-finalisation-chaser', DEF, {
      ranges: { afterHours: '1..720' },
      title: 'Attendance finalisation chaser',
      every: [
        1800000,
        c => {
          let sent = 0;
          for (const x of find(c))
            sent += ctx.notify([ctx.kit.leadIdOf(x.s)], {
              type: 'b4.finalise_chase',
              title: 'Attendance still needs review',
              body: `${x.notFinal} attendance record(s) of ${x.title} are not final.`,
              sessionId: x.s.id,
              dedupeKey: 'b4fin:' + x.s.id,
            }).length;
          return { sent };
        },
      ],
      extra: (r, c) => ({
        open: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(({ s, ...x }) => x),
      }),
    });
  },
};
