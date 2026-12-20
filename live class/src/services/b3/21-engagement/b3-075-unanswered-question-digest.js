// B3-075: after a class ends, the lead gets one digest of the questions that never got an answer (most-voted first) so nothing is lost.
import { autoUi } from '../../../core/kit.js';
const DEF = { delayMin: 10, lookbackHours: 48 };
export default {
  id: 'unanswered-question-digest',
  order: 143.4,
  group: 'engagement',
  codes: {
    'B3-075': ['B', 'Unanswered-question digest: one post-class digest of open questions to the lead'],
  },
  ui: autoUi('unanswered-question-digest', {
    title: 'Unanswered questions',
    summary:
      'N minutes after a class ends, open questions are summarised (top 3 by votes + count) for the lead trainer. Sent once per class.',
    def: DEF,
    labels: { delayMin: 'Send N min after end', lookbackHours: 'Ignore classes older than (h)' },
    rows: 'pending',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'open', label: 'Open questions' },
    ],
  }),
  init(ctx) {
    const open = s =>
      ctx.db
        .t('questions')
        .where(q => q.sessionId === s.id && q.status === 'open')
        .sort((a, b) => b.votes.length - a.votes.length);
    ctx.kit.auto('unanswered-question-digest', DEF, {
      ranges: { delayMin: '0..1440', lookbackHours: '1..720' },
      title: 'Unanswered questions',
      every: [
        120000,
        c => {
          let n = 0;
          for (const s of ctx.kit.sessionsWhere(
            x =>
              x.status === 'ended' &&
              x.actualEnd &&
              Date.now() - x.actualEnd >= c.delayMin * 60000 &&
              Date.now() - x.actualEnd <= c.lookbackHours * 3600000,
          )) {
            const q = open(s);
            if (!q.length) continue;
            n += ctx.notify([ctx.kit.leadIdOf(s)], {
              type: 'questions.unanswered',
              title: `${q.length} unanswered question(s) in ${ctx.kit.cls(s).title}`,
              body: q
                .slice(0, 3)
                .map(x => `“${ctx.kit.text.cap(x.text, 90)}” (${x.votes.length} votes)`)
                .join(' · '),
              sessionId: s.id,
              dedupeKey: 'unq:' + s.id,
            }).length;
          }
          return { sent: n };
        },
      ],
      extra: r => ({
        pending: ctx.kit
          .sessionsWhere(x => x.status === 'ended' && ctx.kit.mineOrAdmin(r, x) && open(x).length)
          .map(s => ({ title: ctx.kit.cls(s).title, open: open(s).length })),
      }),
    });
  },
};
