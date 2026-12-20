// B3-027: moves ended/cancelled sessions to "archived" after N days once nothing is waiting on a human (no pending attendance review).
import { autoUi } from '../../../core/kit.js';
const DEF = { afterDays: 30 };
export default {
  id: 'session-archiver',
  order: 119.6,
  group: 'autopilot',
  codes: {
    'B3-027': [
      'B',
      'Session archiver: ended/cancelled sessions archived after N days when no review is pending',
    ],
  },
  ui: autoUi('session-archiver', {
    title: 'Session archiver',
    summary:
      'Keeps dashboards clean: archives sessions N days after they ended or were cancelled unless attendance records still need review.',
    def: DEF,
    labels: { afterDays: 'Archive after (days)' },
    rows: 'due',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'status', label: 'Status' },
      { key: 'blocked', label: 'Blocked by pending review', fmt: 'bool' },
    ],
  }),
  init(ctx) {
    const due = c =>
      ctx.kit
        .sessionsWhere(
          s =>
            ['ended', 'cancelled'].includes(s.status) &&
            Date.now() - (s.actualEnd || s.plannedEnd) >= c.afterDays * 86400000,
        )
        .map(s => ({ s, blocked: ctx.kit.attendanceOf(s.id).some(a => a.state === 'pending_review') }));
    ctx.kit.auto('session-archiver', DEF, {
      ranges: { afterDays: '1..3650' },
      title: 'Session archiver',
      every: [
        3600000,
        c => {
          let n = 0;
          for (const { s, blocked } of due(c))
            if (!blocked) {
              ctx.sm.transition(s, 'archived', { reason: 'auto_archive' });
              n++;
            }
          return { archived: n };
        },
      ],
      extra: (r, c) => ({
        due: due(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(x => ({ title: ctx.kit.cls(x.s).title, status: x.s.status, blocked: x.blocked })),
      }),
    });
  },
};
