// B3-015: nudges enrolled students who have not joined a live class N minutes after it started (once per student per session).
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 5, maxAgeMin: 45 };
export default {
  id: 'student-late-nudge',
  order: 113,
  group: 'autopilot',
  codes: {
    'B3-015': [
      'B',
      'Late-student nudge: enrolled but absent students are notified once, N minutes after start',
    ],
  },
  ui: autoUi('student-late-nudge', {
    title: 'Late-student nudge',
    summary:
      'Finds enrolled students with no admission or waiting entry once a live class is N minutes old and sends one reminder each. Stops nudging after the maximum age.',
    def: DEF,
    labels: { afterMin: 'Minutes after live start', maxAgeMin: 'Stop nudging after (min)' },
    rows: 'pending',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'absent', label: 'Enrolled but not joined' },
      { key: 'liveMin', label: 'Live for (min)' },
    ],
  }),
  init(ctx) {
    const absent = s => {
      const seen = new Set(
        ctx.db
          .t('memberships')
          .where(m => m.sessionId === s.id)
          .map(m => m.userId),
      );
      const ev = new Set(
        ctx.db
          .t('mevents')
          .where(e => e.sessionId === s.id && e.type === 'admitted')
          .map(e => e.userId),
      );
      return ctx.kit
        .rosterOf(s)
        .filter(u => !seen.has(u) && !ev.has(u) && ctx.kit.user(u)?.role === 'student');
    };
    const live = (c, now = Date.now()) =>
      ctx.kit.sessionsWhere(
        s =>
          s.status === 'live' &&
          s.actualStart &&
          now - s.actualStart >= c.afterMin * 60000 &&
          now - s.actualStart <= c.maxAgeMin * 60000,
      );
    ctx.kit.auto('student-late-nudge', DEF, {
      ranges: { afterMin: '1..120', maxAgeMin: '5..240' },
      title: 'Late-student nudge',
      every: [
        30000,
        c => {
          let sent = 0;
          for (const s of live(c)) {
            const ids = absent(s);
            const n = ctx.notify(ids, {
              type: 'class.nudge',
              title: 'Your class has started',
              body: `${ctx.kit.cls(s).title} is live. Tap to join.`,
              sessionId: s.id,
              dedupeKey: 'nudge:' + s.id,
            });
            sent += n.length;
          }
          return { sent };
        },
      ],
      extra: (r, c) => ({
        pending: live(c)
          .filter(s => ctx.kit.mineOrAdmin(r, s))
          .map(s => ({
            title: ctx.kit.cls(s).title,
            absent: absent(s).length,
            liveMin: Math.round((Date.now() - s.actualStart) / 60000),
          })),
      }),
    });
  },
};
