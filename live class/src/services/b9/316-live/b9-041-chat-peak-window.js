// B9-041: the busiest 5-minute window of chat in each class and what share of all messages fell in it.
import { rpt, mine, endedOf, startOf, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'chat-peak-window',
  code: 'B9-041',
  group: 'live9',
  order: 2041,
  path: '/api/v1/b9/live/chat-peak',
  name: 'Chat peak window: the minute-range where the class lit up',
  summary:
    'Messages are binned into 5-minute windows from the class start; the busiest window is reported with its minutes into the class and its share of all messages. A narrow high peak usually marks a confusing point or a good discussion; the lead can check what was on screen then.',
  fields: [
    { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 45, optional: true },
    { name: 'minMessages', label: 'Min messages', type: 'number', default: 10, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'messages', label: 'Messages' },
    { key: 'peakFromMin', label: 'Peak starts (min in)' },
    { key: 'peakCount', label: 'In peak' },
    { key: 'peakSharePct', label: 'Share (%)' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.sinceDays, 45, 1, 365) * 86400000,
      mn = clamp(r.query.minMessages, 10, 2, 1000);
    const rows = [];
    for (const s of endedOf(ctx, { since })) {
      if (!mine(ctx, r, s)) continue;
      const m = ctx.db.t('chat').where(c => c.sessionId === s.id && c.kind === 'msg' && !c.deleted);
      if (m.length < mn) continue;
      const b = new Map();
      for (const c of m) {
        const k = Math.max(0, Math.floor((c.ts - startOf(s)) / 300000));
        b.set(k, (b.get(k) || 0) + 1);
      }
      const [k, n] = [...b].sort((a, c) => c[1] - a[1] || a[0] - c[0])[0];
      rows.push({
        title: ctx.kit.cls(s).title,
        messages: m.length,
        peakFromMin: k * 5,
        peakCount: n,
        peakSharePct: round((100 * n) / m.length, 1),
      });
    }
    rows.sort((a, b) => b.peakSharePct - a.peakSharePct);
    return { rows, summary: `${rows.length} class(es) analysed.` };
  },
});
