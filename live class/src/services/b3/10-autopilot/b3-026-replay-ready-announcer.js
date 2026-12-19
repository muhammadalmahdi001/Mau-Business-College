// B3-026: when a recording finishes processing as complete, the cohort (not staff) is told once that the replay is available.
import { autoUi } from '../../../core/kit.js';
const DEF = { enabled: true };
export default {
  id: 'replay-ready-announcer',
  order: 119.5,
  group: 'autopilot',
  codes: { 'B3-026': ['B', 'Replay-ready announcer: cohort notified once when a complete recording exists'] },
  ui: autoUi('replay-ready-announcer', {
    title: 'Replay-ready announcer',
    summary: 'Complete recordings only (incomplete ones are never announced). Idempotent per recording.',
    def: DEF,
    labels: { enabled: 'Enabled' },
    rows: 'announced',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'recording', label: 'Recording' },
      { key: 'at', label: 'Announced', fmt: 'time' },
    ],
  }),
  init(ctx) {
    const T = () => ctx.db.t('b3_replay_announced');
    ctx.kit.auto('replay-ready-announcer', DEF, {
      title: 'Replay-ready announcer',
      every: [
        60000,
        c => {
          if (!c.enabled) return { disabled: true };
          let n = 0;
          for (const rec of ctx.db
            .t('recordings')
            .where(x => x.state === 'complete' && !T().find(a => a.recordingId === x.id))) {
            const s = ctx.db.t('sessions').get(rec.sessionId);
            if (!s) continue;
            const cls = ctx.kit.cls(s);
            const staff = new Set(ctx.kit.staffIdsOf(s));
            const ids = ctx.audienceOf(s, cls).filter(u => !staff.has(u));
            ctx.notify(ids, {
              type: 'replay.ready',
              title: 'Replay available',
              body: `The recording of ${cls.title} is ready to watch.`,
              sessionId: s.id,
              dedupeKey: 'rr:' + rec.id,
            });
            T().insert({ recordingId: rec.id, sessionId: s.id, count: ids.length });
            n++;
          }
          return { announced: n };
        },
      ],
      extra: () => ({
        announced: T()
          .all()
          .slice(-30)
          .reverse()
          .map(a => ({
            title: ctx.kit.cls(ctx.db.t('sessions').get(a.sessionId) || {})?.title,
            recording: a.recordingId,
            at: a.createdAt,
          })),
      }),
    });
  },
};
