// B8-047: a flood of student chat messages pauses student chat for two minutes; the previous mode is restored automatically.
import { watched, b8t, clamp } from '../../../lib/b8.js';
export default watched({
  id: 'chat-rate-governor',
  code: 'B8-047',
  group: 'live8',
  order: 1305,
  path: '/api/v1/b8/live/chat-governor',
  name: 'Chat rate governor: pause student chat during a flood, restore it when calm',
  summary:
    'When students post more than the limit (default 20) messages in the last 60 seconds in a live class, chat is switched to staff-only for 2 minutes and everyone is told. When the pause is over and the rate has fallen below half the limit the earlier chat mode is restored. Staff can still switch chat themselves at any time.',
  fields: [{ name: 'perMinute', label: 'Messages per minute', type: 'number', default: 20, optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'rate', label: 'Msgs last minute' },
    { key: 'state', label: 'State' },
  ],
  run(ctx, r) {
    const lim = clamp(r.query.perMinute, 20, 3, 500),
      now = Date.now();
    const G = b8t(ctx)('chat_gov');
    const rows = [];
    for (const s of ctx.db.t('sessions').where(s => s.status === 'live')) {
      if (!ctx.kit.mineOrAdmin(r, s)) continue;
      const rate = ctx.db
        .t('chat')
        .count(
          c =>
            c.sessionId === s.id &&
            c.role === 'student' &&
            c.kind === 'msg' &&
            !c.deleted &&
            c.ts >= now - 60000,
        );
      const cfg = ctx.sstate(s.id, 'chatcfg', () => ({ mode: null }));
      const g = G.find(x => x.sessionId === s.id && !x.restored);
      let state = 'normal';
      if (g) {
        state = 'paused';
        if (now >= g.until && rate < lim / 2) {
          state = 'restored';
          if (r.system) {
            cfg.mode = g.prevMode;
            G.update(g.id, { restored: true });
            ctx.save();
            ctx.rt.publish(s.id, 'chat.config', { mode: g.prevMode || 'all' });
          }
        }
      } else if (rate > lim) {
        state = 'flood';
        if (r.system) {
          G.insert({ sessionId: s.id, prevMode: cfg.mode ?? null, until: now + 120000, restored: false });
          cfg.mode = 'staff_only';
          ctx.save();
          ctx.rt.publish(s.id, 'chat.config', { mode: 'staff_only' });
          ctx.kit.alert({
            kind: 'live.chat_flood',
            sessionId: s.id,
            key: 'b8flood:' + s.id,
            severity: 'warn',
            ttlMs: 120000,
            text: `Chat flood (${rate}/min): student chat paused for 2 minutes.`,
          });
          state = 'paused';
        }
      }
      if (state !== 'normal') rows.push({ title: ctx.kit.cls(s).title, rate, state });
    }
    return { rows, summary: `${rows.length} class(es) affected.` };
  },
});
