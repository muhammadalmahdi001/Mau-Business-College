// B9-047: one person posting the same text three or more times within two minutes in a class chat.
import { rpt, mine, normText, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'repeat-message-detector',
  code: 'B9-047',
  group: 'live9',
  order: 2047,
  path: '/api/v1/b9/live/repeat-messages',
  name: 'Repeat-message detector: the same text posted again and again',
  summary:
    'Messages are normalised (case, punctuation, spacing) and grouped by sender. Three or more identical messages within the window (default 120 seconds) are reported with the count and the first and last time. Typical causes are a frozen send button on a slow link or deliberate flooding.',
  fields: [
    { name: 'windowSec', label: 'Window (s)', type: 'number', default: 120, optional: true },
    { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 30, optional: true },
  ],
  cols: [
    { key: 'name', label: 'Sender' },
    { key: 'title', label: 'Class' },
    { key: 'text', label: 'Text' },
    { key: 'count', label: 'Times' },
    { key: 'first', label: 'First', fmt: 'time' },
  ],
  run(ctx, r) {
    const w = clamp(r.query.windowSec, 120, 10, 3600) * 1000,
      since = Date.now() - clamp(r.query.sinceDays, 30, 1, 365) * 86400000;
    const by = new Map();
    for (const c of ctx.db.t('chat').where(c => c.kind === 'msg' && c.ts >= since && c.text)) {
      const k = c.sessionId + '|' + c.userId + '|' + normText(c.text);
      if (normText(c.text).length < 2) continue;
      (by.get(k) || by.set(k, []).get(k)).push(c);
    }
    const rows = [];
    for (const list of by.values()) {
      list.sort((a, b) => a.ts - b.ts);
      for (let i = 0; i + 2 < list.length; i++) {
        let j = i;
        while (j + 1 < list.length && list[j + 1].ts - list[i].ts <= w) j++;
        if (j - i + 1 >= 3) {
          const s = ctx.db.t('sessions').get(list[i].sessionId);
          if (s && mine(ctx, r, s))
            rows.push({
              name: list[i].name,
              title: ctx.kit.cls(s)?.title,
              text: String(list[i].text).slice(0, 60),
              count: j - i + 1,
              first: list[i].ts,
            });
          i = j;
        }
      }
    }
    rows.sort((a, b) => b.count - a.count);
    return { rows, summary: `${rows.length} repeat burst(s).` };
  },
});
