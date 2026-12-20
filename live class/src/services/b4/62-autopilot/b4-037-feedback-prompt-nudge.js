// B4-037: once, shortly after a class, asks students who attended but gave no feedback to rate it.
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 30, withinMin: 240 };
export default {
  id: 'feedback-prompt-nudge',
  order: 252,
  group: 'autopilot2',
  codes: {
    'B4-037': ['B', 'Feedback prompt nudge: attended-but-no-feedback students asked once after class'],
  },
  ui: autoUi('feedback-prompt-nudge', {
    title: 'Feedback prompt nudge',
    summary:
      'For classes that ended between “after” and “within” minutes ago, each student who attended and has not submitted feedback gets one notification. One nudge per student per class (dedupe key); nobody is nagged twice.',
    def: DEF,
    labels: { afterMin: 'Wait after class end (min)', withinMin: 'Stop nudging after (min)' },
    rows: 'pending',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'missing', label: 'Attended, no feedback' },
    ],
  }),
  init(ctx) {
    const T = n => ctx.db.t(n);
    const find = c => {
      const now = Date.now();
      const out = [];
      for (const s of ctx.kit.sessionsWhere(
        s =>
          s.status === 'ended' &&
          s.actualEnd &&
          now - s.actualEnd >= c.afterMin * 60000 &&
          now - s.actualEnd <= c.withinMin * 60000,
      )) {
        const fb = new Set(
          T('feedback')
            .where(f => f.sessionId === s.id)
            .map(f => f.userId),
        );
        const miss = ctx.kit
          .attendanceOf(s.id)
          .filter(a => ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a)) && !fb.has(a.userId))
          .map(a => a.userId);
        out.push({ s, miss });
      }
      return out;
    };
    ctx.kit.auto('feedback-prompt-nudge', DEF, {
      ranges: { afterMin: '1..1440', withinMin: '5..4320' },
      title: 'Feedback prompt nudge',
      every: [
        120000,
        c => {
          let sent = 0;
          for (const { s, miss } of find(c))
            sent += ctx.notify(miss, {
              type: 'b4.feedback_prompt',
              title: 'How was today’s class?',
              body: `Please rate ${ctx.kit.cls(s).title}: it takes under a minute and helps your trainer.`,
              sessionId: s.id,
              dedupeKey: 'b4fb:' + s.id,
            }).length;
          return { sent };
        },
      ],
      extra: (r, c) => ({
        pending: find(c)
          .filter(x => ctx.kit.mineOrAdmin(r, x.s))
          .map(x => ({ title: ctx.kit.cls(x.s).title, missing: x.miss.length })),
      }),
    });
  },
};
