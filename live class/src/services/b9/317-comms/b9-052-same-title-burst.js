// B9-052: one person receiving the same notification title many times within a short window.
import { rpt, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'same-title-burst',
  code: 'B9-052',
  group: 'comms9',
  order: 2052,
  who: ['admin'],
  path: '/api/v1/b9/comms/same-title-burst',
  name: 'Same-title burst: a person pinged repeatedly with the same title',
  summary:
    'Groups notifications by person and title and reports any run of at least N (default 4) inside the window (default 10 minutes). The pattern points to an automation that re-sends because it forgot it already sent, even when each message has a different dedupe key.',
  fields: [
    { name: 'minCount', label: 'At least', type: 'number', default: 4, optional: true },
    { name: 'windowMin', label: 'Window (min)', type: 'number', default: 10, optional: true },
    { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 7, optional: true },
  ],
  cols: [
    { key: 'name', label: 'Person' },
    { key: 'title', label: 'Title' },
    { key: 'count', label: 'Count' },
    { key: 'first', label: 'First', fmt: 'time' },
    { key: 'type', label: 'Type' },
  ],
  run(ctx, r) {
    const min = clamp(r.query.minCount, 4, 2, 1000),
      w = clamp(r.query.windowMin, 10, 1, 1440) * 60000,
      since = Date.now() - clamp(r.query.sinceDays, 7, 1, 90) * 86400000;
    const by = new Map();
    for (const n of ctx.db.t('notifications').where(n => n.createdAt >= since)) {
      const k = n.userId + '|' + n.title;
      (by.get(k) || by.set(k, []).get(k)).push(n);
    }
    const rows = [];
    for (const l of by.values()) {
      l.sort((a, b) => a.createdAt - b.createdAt);
      for (let i = 0; i < l.length; i++) {
        let j = i;
        while (j + 1 < l.length && l[j + 1].createdAt - l[i].createdAt <= w) j++;
        if (j - i + 1 >= min) {
          rows.push({
            name: ctx.kit.userName(l[i].userId),
            title: l[i].title,
            count: j - i + 1,
            first: l[i].createdAt,
            type: l[i].type,
          });
          i = j;
        }
      }
    }
    rows.sort((a, b) => b.count - a.count);
    return { rows, summary: `${rows.length} burst(s) found.` };
  },
});
