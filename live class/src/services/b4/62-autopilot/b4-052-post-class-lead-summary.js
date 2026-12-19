// B4-052: shortly after a class ends, the lead gets one summary: counts per status and students with consecutive absences.
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 5, withinMin: 90 };
export default {
  id: 'post-class-lead-summary',
  order: 267,
  group: 'autopilot2',
  codes: {
    'B4-052': ['B', 'Post-class lead summary: status counts and consecutive-absence names, once per class'],
  },
  ui: autoUi('post-class-lead-summary', {
    title: 'Post-class lead summary',
    summary:
      'Between the configured minutes after a class ends, the lead receives one notification: counts of present, late, left early, absent and excused, and the names of students absent this class and the one before. One per class (dedupe key).',
    def: DEF,
    labels: { afterMin: 'Wait after class end (min)', withinMin: 'Stop after (min)' },
    rows: 'recent',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'summary', label: 'Summary' },
    ],
  }),
  init(ctx) {
    const build = s => {
      const cl = ctx.kit.cls(s);
      const c = {};
      for (const a of ctx.kit.attendanceOf(s.id)) {
        const st = ctx.kit.statusOf(a);
        c[st] = (c[st] || 0) + 1;
      }
      const M = ctx.kit.matrix({ cohortId: cl.cohortId });
      const i = M.sessions.findIndex(x => x.id === s.id);
      const prev = i > 0 ? M.sessions[i - 1] : null;
      const twice = prev
        ? M.students
            .filter(u => M.status(s.id, u) === 'absent' && M.status(prev.id, u) === 'absent')
            .map(ctx.kit.userName)
        : [];
      return {
        title: cl.title,
        counts: c,
        twice,
        summary:
          Object.entries(c)
            .map(([k, v]) => `${k} ${v}`)
            .join(', ') + (twice.length ? `; absent twice running: ${twice.join(', ')}` : ''),
      };
    };
    const find = c =>
      ctx.kit.sessionsWhere(
        s =>
          s.status === 'ended' &&
          s.actualEnd &&
          Date.now() - s.actualEnd >= c.afterMin * 60000 &&
          Date.now() - s.actualEnd <= c.withinMin * 60000,
      );
    ctx.kit.auto('post-class-lead-summary', DEF, {
      ranges: { afterMin: '1..720', withinMin: '5..4320' },
      title: 'Post-class lead summary',
      every: [
        120000,
        c => {
          let sent = 0;
          for (const s of find(c)) {
            const b = build(s);
            sent += ctx.notify([ctx.kit.leadIdOf(s)], {
              type: 'b4.class_summary',
              title: `Summary: ${b.title}`,
              body: b.summary || 'No attendance records.',
              sessionId: s.id,
              dedupeKey: 'b4sum:' + s.id,
            }).length;
          }
          return { sent };
        },
      ],
      extra: (r, c) => ({
        recent: find(c)
          .filter(s => ctx.kit.mineOrAdmin(r, s))
          .map(s => {
            const b = build(s);
            return { title: b.title, summary: b.summary };
          }),
      }),
    });
  },
};
