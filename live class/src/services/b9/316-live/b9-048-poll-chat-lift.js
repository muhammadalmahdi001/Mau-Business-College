// B9-048: chat messages in the 3 minutes after a poll opens against the 3 minutes before — does a poll start a conversation?
import { rpt, mine, endedOf, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'poll-chat-lift',
  code: 'B9-048',
  group: 'live9',
  order: 2048,
  path: '/api/v1/b9/live/poll-chat-lift',
  name: 'Poll chat lift: do polls start a conversation in the chat?',
  summary:
    'For each poll the number of chat messages in the window after it opened (default 3 minutes) is compared with the same window before it. A positive lift means the poll woke the room; polls with zero or negative lift in a class that is otherwise chatty are probably not being noticed.',
  fields: [
    { name: 'windowMin', label: 'Window (min)', type: 'number', default: 3, optional: true },
    { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 60, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'poll', label: 'Poll' },
    { key: 'before', label: 'Messages before' },
    { key: 'after', label: 'Messages after' },
    { key: 'lift', label: 'Lift' },
  ],
  run(ctx, r) {
    const w = clamp(r.query.windowMin, 3, 1, 30) * 60000,
      since = Date.now() - clamp(r.query.sinceDays, 60, 1, 365) * 86400000;
    const rows = [];
    for (const s of endedOf(ctx, { since })) {
      if (!mine(ctx, r, s)) continue;
      const m = ctx.db.t('chat').where(c => c.sessionId === s.id && c.kind === 'msg' && !c.deleted);
      for (const p of ctx.db.t('polls').where(p => p.sessionId === s.id)) {
        const t = p.openedAt || p.createdAt;
        const b = m.filter(c => c.ts >= t - w && c.ts < t).length,
          a = m.filter(c => c.ts >= t && c.ts < t + w).length;
        if (a + b)
          rows.push({ title: ctx.kit.cls(s).title, poll: p.title, before: b, after: a, lift: a - b });
      }
    }
    rows.sort((a, b) => b.lift - a.lift);
    return {
      rows,
      summary: `${rows.filter(x => x.lift > 0).length} of ${rows.length} poll(s) raised chat activity.`,
    };
  },
});
