// B4-045: reminds a lead who ended a class without recording any outcomes covered or shared notes.
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 20, withinMin: 180 };
export default {
  id: 'notes-completion-reminder',
  order: 260,
  group: 'autopilot2',
  codes: {
    'B4-045': [
      'B',
      'Notes completion reminder: no outcomes ticked and no shared notes after class → lead reminded once',
    ],
  },
  ui: autoUi('notes-completion-reminder', {
    title: 'Notes completion reminder',
    summary:
      'For classes that ended between the two times, if no learning outcome was ticked as covered and the shared notes are empty, the lead is reminded once (dedupe per class), because absent students rely on those notes.',
    def: DEF,
    labels: { afterMin: 'Wait after class end (min)', withinMin: 'Stop after (min)' },
    rows: 'missing',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'endedMinAgo', label: 'Ended (min ago)' },
    ],
  }),
  init(ctx) {
    const S = ctx.db.t('sstate');
    const find = c =>
      ctx.kit
        .sessionsWhere(
          s =>
            s.status === 'ended' &&
            s.actualEnd &&
            Date.now() - s.actualEnd >= c.afterMin * 60000 &&
            Date.now() - s.actualEnd <= c.withinMin * 60000,
        )
        .filter(
          s =>
            !S.get(s.id + ':outcomes')?.v?.done?.length &&
            !String(S.get(s.id + ':sharednotes')?.v?.text || '').trim(),
        );
    ctx.kit.auto('notes-completion-reminder', DEF, {
      ranges: { afterMin: '1..1440', withinMin: '5..4320' },
      title: 'Notes completion reminder',
      every: [
        300000,
        c => {
          let sent = 0;
          for (const s of find(c))
            sent += ctx.notify([ctx.kit.leadIdOf(s)], {
              type: 'b4.notes_reminder',
              title: 'Add notes for absent students',
              body: `No outcomes or notes were recorded for ${ctx.kit.cls(s).title}.`,
              sessionId: s.id,
              dedupeKey: 'b4notes:' + s.id,
            }).length;
          return { sent };
        },
      ],
      extra: (r, c) => ({
        missing: find(c)
          .filter(s => ctx.kit.mineOrAdmin(r, s))
          .map(s => ({
            title: ctx.kit.cls(s).title,
            endedMinAgo: Math.round((Date.now() - s.actualEnd) / 60000),
          })),
      }),
    });
  },
};
