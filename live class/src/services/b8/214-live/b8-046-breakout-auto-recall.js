// B8-046: breakout rooms that have been open longer than the allowed minutes are closed and everyone is called back to the main room.
import { watched, clamp } from '../../../lib/b8.js';
export default watched({
  id: 'breakout-auto-recall',
  code: 'B8-046',
  group: 'live8',
  order: 1304,
  path: '/api/v1/b8/live/breakout-recall',
  name: 'Breakout auto-recall: rooms closed after the allowed time',
  summary:
    'Room age = time since the oldest “assigned” history entry of the currently open rooms. Rooms older than the limit (default 20 minutes) are returned exactly as the breakout panel’s “return all” does (history entries, a return message to every member, state update). Closed rooms are never recalled twice.',
  fields: [{ name: 'maxMinutes', label: 'Allowed minutes', type: 'number', default: 20, optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'rooms', label: 'Rooms' },
    { key: 'ageMin', label: 'Open (min)' },
    { key: 'recalled', label: 'Recalled' },
  ],
  run(ctx, r) {
    const max = clamp(r.query.maxMinutes, 20, 1, 240) * 60000,
      now = Date.now();
    const rows = [];
    for (const s of ctx.db.t('sessions').where(s => s.status === 'live')) {
      if (!ctx.kit.mineOrAdmin(r, s)) continue;
      const st = ctx.sstate(s.id, 'breakouts', { rooms: [] });
      if (!st.rooms.length) continue;
      const hs = ctx.db.t('breakout_history').where(h => h.sessionId === s.id && h.type === 'assigned');
      const ids = new Set(st.rooms.flatMap(x => x.members));
      const start = Math.min(...hs.filter(h => ids.has(h.userId)).map(h => h.ts));
      if (!Number.isFinite(start)) continue;
      const age = now - start;
      let recalled = false;
      if (age > max && r.system) {
        for (const room of st.rooms)
          for (const m of room.members) {
            ctx.db.t('breakout_history').insert({
              sessionId: s.id,
              type: 'returned',
              ts: now,
              userId: m,
              room: room.id,
              actor: 'system',
            });
            ctx.rt.publish(s.id, 'breakout.returned', {}, { to: [m] });
          }
        st.rooms = [];
        ctx.save();
        ctx.rt.publish(s.id, 'breakout.state', { active: false });
        ctx.kit.audit('b8.breakout_auto_recall', { ageMin: Math.round(age / 60000) }, { sessionId: s.id });
        recalled = true;
      }
      if (age > max)
        rows.push({
          title: ctx.kit.cls(s).title,
          rooms: recalled ? 0 : st.rooms.length,
          ageMin: Math.round(age / 60000),
          recalled,
        });
    }
    return { rows, summary: `${rows.filter(x => x.recalled).length} class(es) recalled.` };
  },
});
