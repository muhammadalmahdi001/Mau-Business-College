// B9-045: share of attendees who gave end-of-class feedback, per class, with the mean ratings.
import { rpt, mine, endedOf, avg, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'feedback-response-rate',
  code: 'B9-045',
  group: 'live9',
  order: 2045,
  path: '/api/v1/b9/live/feedback-rate',
  name: 'Feedback response rate: is the feedback form being used?',
  summary:
    'Feedback forms are only useful when enough students fill them in. Per class the response share of attendees is shown with the mean clarity, pace and tech ratings; classes under the threshold (default 30%) are marked as too thin to trust.',
  fields: [
    { name: 'minRatePct', label: 'Thin below (%)', type: 'number', default: 30, optional: true },
    { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 60, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'responses', label: 'Responses' },
    { key: 'present', label: 'Present' },
    { key: 'ratePct', label: 'Rate (%)' },
    { key: 'clarity', label: 'Clarity' },
    { key: 'pace', label: 'Pace' },
    { key: 'tech', label: 'Tech' },
    { key: 'flag', label: 'Flag' },
  ],
  run(ctx, r) {
    const th = clamp(r.query.minRatePct, 30, 1, 100),
      since = Date.now() - clamp(r.query.sinceDays, 60, 1, 365) * 86400000;
    const rows = [];
    for (const s of endedOf(ctx, { since })) {
      if (!mine(ctx, r, s)) continue;
      const present = ctx.kit
        .attendanceOf(s.id)
        .filter(a => ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a))).length;
      const f = ctx.db.t('feedback').where(x => x.sessionId === s.id);
      if (!present && !f.length) continue;
      const rate = present ? (100 * f.length) / present : null;
      rows.push({
        title: ctx.kit.cls(s).title,
        responses: f.length,
        present,
        ratePct: rate === null ? null : round(rate, 1),
        clarity: f.length ? round(avg(f.map(x => x.clarity)), 2) : null,
        pace: f.length ? round(avg(f.map(x => x.pace)), 2) : null,
        tech: f.length ? round(avg(f.map(x => x.tech)), 2) : null,
        flag: rate !== null && rate < th ? 'too thin' : '',
      });
    }
    rows.sort((a, b) => (a.ratePct ?? 0) - (b.ratePct ?? 0));
    return {
      rows,
      summary: `${rows.filter(x => x.flag).length} of ${rows.length} class(es) have too little feedback.`,
    };
  },
});
