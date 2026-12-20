// B9-040: time from a student’s question in chat to the next message by a trainer or admin in the same class.
import { rpt, mine, endedOf, median, quantile, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'staff-reply-latency',
  code: 'B9-040',
  group: 'live9',
  order: 2040,
  path: '/api/v1/b9/live/reply-latency',
  name: 'Staff reply latency: how long chat questions wait for the trainer',
  summary:
    'For every student chat question (ends with “?”) the delay until the next staff message in that class is measured. Per class the median, the 90th percentile and the number of questions never followed by a staff message are shown, slowest median first. Staff may have answered by voice, so this is a signal, not proof of neglect.',
  fields: [{ name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 45, optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'questions', label: 'Questions' },
    { key: 'medianSec', label: 'Median wait (s)' },
    { key: 'p90Sec', label: '90th pct (s)' },
    { key: 'unanswered', label: 'No staff message after' },
  ],
  run(ctx, r) {
    const since = Date.now() - clamp(r.query.sinceDays, 45, 1, 365) * 86400000;
    const rows = [];
    for (const s of endedOf(ctx, { since })) {
      if (!mine(ctx, r, s)) continue;
      const m = ctx.db
        .t('chat')
        .where(c => c.sessionId === s.id && c.kind === 'msg' && !c.deleted)
        .sort((a, b) => a.ts - b.ts);
      const staff = m.filter(c => ['trainer', 'admin'].includes(c.role));
      const w = [];
      let un = 0,
        n = 0;
      for (const c of m) {
        if (c.role !== 'student' || !/\?\s*$/.test(String(c.text || ''))) continue;
        n++;
        const rep = staff.find(x => x.ts > c.ts);
        if (rep) w.push((rep.ts - c.ts) / 1000);
        else un++;
      }
      if (n)
        rows.push({
          title: ctx.kit.cls(s).title,
          questions: n,
          medianSec: w.length ? round(median(w), 1) : null,
          p90Sec: w.length ? round(quantile(w, 0.9), 1) : null,
          unanswered: un,
        });
    }
    rows.sort((a, b) => (b.medianSec ?? 1e9) - (a.medianSec ?? 1e9));
    return { rows, summary: `${rows.length} class(es) with chat questions.` };
  },
});
