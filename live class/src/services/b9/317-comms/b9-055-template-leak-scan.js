// B9-055: sent notifications whose text still shows an unfilled placeholder or a “undefined” / “null” / “NaN” leak.
import { rpt, clamp } from '../../../lib/b9.js';
const BAD = /\{\{|\}\}|\bundefined\b|\bnull\b|\bNaN\b|\[object Object\]/;
export default rpt({
  id: 'template-leak-scan',
  code: 'B9-055',
  group: 'comms9',
  order: 2055,
  who: ['admin'],
  path: '/api/v1/b9/comms/template-leaks',
  name: 'Template leak scan: sent messages that show raw placeholders or “undefined”',
  summary:
    'Scans the title and body of notifications already sent for unfilled {{placeholders}}, the words undefined, null and NaN, or “[object Object]”. This finds mistakes the template linter cannot, because they only appear when real data is missing at send time.',
  fields: [{ name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 30, optional: true }],
  cols: [
    { key: 'type', label: 'Type' },
    { key: 'leaks', label: 'Messages with a leak' },
    { key: 'example', label: 'Example' },
    { key: 'lastSeen', label: 'Last', fmt: 'time' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.sinceDays, 30, 1, 365) * 86400000;
    const m = new Map();
    for (const n of ctx.db.t('notifications').where(n => n.createdAt >= since)) {
      const t = `${n.title} ${n.body}`;
      if (!BAD.test(t)) continue;
      const o = m.get(n.type) || m.set(n.type, { n: 0, ex: t.slice(0, 90), last: 0 }).get(n.type);
      o.n++;
      o.last = Math.max(o.last, n.createdAt);
    }
    const rows = [...m]
      .map(([t, o]) => ({ type: t, leaks: o.n, example: o.ex, lastSeen: o.last }))
      .sort((a, b) => b.leaks - a.leaks);
    return { rows, summary: `${rows.length} notification type(s) leaking.` };
  },
});
