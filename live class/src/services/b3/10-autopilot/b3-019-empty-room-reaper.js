// B3-019: ends a live/paused class that has had nobody in the room for N minutes (frees the session and triggers attendance finalisation).
import { autoUi } from '../../../core/kit.js';
const DEF = { afterMin: 10 };
export default {
  id: 'empty-room-reaper',
  order: 117,
  group: 'autopilot',
  codes: { 'B3-019': ['B', 'Empty-room reaper: ends live classes abandoned for N minutes'] },
  ui: autoUi('empty-room-reaper', {
    title: 'Empty-room reaper',
    summary:
      'Tracks when a live or paused class first became empty and ends it with reason "empty_room" after N minutes, so forgotten sessions do not stay live.',
    def: DEF,
    labels: { afterMin: 'Minutes empty before ending' },
    rows: 'empty',
    cols: [
      { key: 'title', label: 'Class' },
      { key: 'emptyMin', label: 'Empty for (min)' },
    ],
  }),
  init(ctx) {
    const st = sid => ctx.sstate(sid, 'b3-empty', { since: null });
    const cands = () => ctx.kit.sessionsWhere(s => ['live', 'paused'].includes(s.status));
    ctx.kit.auto('empty-room-reaper', DEF, {
      ranges: { afterMin: '1..240' },
      title: 'Empty-room reaper',
      every: [
        30000,
        c => {
          let ended = 0;
          for (const s of cands()) {
            const state = st(s.id);
            if (ctx.seats.occupied(s.id) > 0) {
              if (state.since) {
                state.since = null;
                ctx.save();
              }
              continue;
            }
            if (!state.since) {
              state.since = Date.now();
              ctx.save();
              continue;
            }
            if (Date.now() - state.since >= c.afterMin * 60000) {
              ctx.sm.transition(s, 'ended', { reason: 'empty_room' });
              ended++;
            }
          }
          return { ended };
        },
      ],
      extra: r => ({
        empty: cands()
          .filter(s => st(s.id).since && ctx.kit.mineOrAdmin(r, s))
          .map(s => ({
            title: ctx.kit.cls(s).title,
            emptyMin: Math.round((Date.now() - st(s.id).since) / 60000),
          })),
      }),
    });
  },
};
