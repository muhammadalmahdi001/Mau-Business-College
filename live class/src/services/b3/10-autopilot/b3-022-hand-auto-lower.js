// B3-022: clears raised hands that went stale or belong to people who left the room, so the queue the trainer sees is always actionable.
import { autoUi } from '../../../core/kit.js';
const DEF = { staleMin: 10 };
export default {
  id: 'hand-auto-lower',
  order: 119.1,
  group: 'autopilot',
  codes: { 'B3-022': ['B', 'Hand auto-lower: drops stale raised hands and hands of people who left'] },
  ui: autoUi('hand-auto-lower', {
    title: 'Hand auto-lower',
    summary:
      'A hand is lowered automatically after N minutes or when its owner is no longer in the room; the hand queue is re-broadcast.',
    def: DEF,
    labels: { staleMin: 'Lower after (min)' },
    rows: 'lowered',
    cols: [
      { key: 'at', label: 'When', fmt: 'time' },
      { key: 'name', label: 'Who' },
      { key: 'why', label: 'Reason' },
    ],
  }),
  init(ctx) {
    const log = [];
    ctx.kit.auto('hand-auto-lower', DEF, {
      ranges: { staleMin: '1..120' },
      title: 'Hand auto-lower',
      every: [
        20000,
        c => {
          let n = 0;
          for (const s of ctx.kit.sessionsWhere(x => ['live', 'paused', 'open'].includes(x.status))) {
            const row = ctx.db.t('sstate').get(s.id + ':hands');
            if (!row?.v.queue.length) continue;
            const keep = [];
            for (const e of row.v.queue) {
              const m = ctx.seats.activeMember(s.id, e.userId);
              const why = !m ? 'left_room' : Date.now() - e.ts > c.staleMin * 60000 ? 'stale' : null;
              if (why) {
                log.unshift({ at: Date.now(), name: e.name, why });
                n++;
              } else keep.push(e);
            }
            if (keep.length !== row.v.queue.length) {
              row.v.queue = keep;
              ctx.save();
              ctx.rt.publish(s.id, 'hand.queue', { queue: keep });
            }
          }
          log.length = Math.min(log.length, 50);
          return { lowered: n };
        },
      ],
      extra: () => ({ lowered: log }),
    });
  },
};
