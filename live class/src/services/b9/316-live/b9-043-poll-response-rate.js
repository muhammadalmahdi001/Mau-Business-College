// B9-043: per poll, responses against the students who were in the class; low-response polls are listed.
import { rpt, mine, endedOf, round, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'poll-response-rate',
  code: 'B9-043',
  group: 'live9',
  order: 2043,
  path: '/api/v1/b9/live/poll-response-rate',
  name: 'Poll response rate: how many of the students present actually answered',
  summary:
    'For each poll in an ended class the number of responses is divided by the students who attended (present, late, left early). A rate below the threshold (default 50%) means the poll did not reach the room — too short, too hidden, or asked at the wrong moment.',
  fields: [
    { name: 'minRatePct', label: 'Flag below (%)', type: 'number', default: 50, optional: true },
    { name: 'sinceDays', label: 'Look back (days)', type: 'number', default: 60, optional: true },
  ],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'poll', label: 'Poll' },
    { key: 'responses', label: 'Responses' },
    { key: 'present', label: 'Students present' },
    { key: 'ratePct', label: 'Rate (%)' },
  ],
  run(ctx, r) {
    const th = clamp(r.query.minRatePct, 50, 1, 100),
      since = Date.now() - clamp(r.query.sinceDays, 60, 1, 365) * 86400000;
    const rows = [];
    for (const s of endedOf(ctx, { since })) {
      if (!mine(ctx, r, s)) continue;
      const present = ctx.kit
        .attendanceOf(s.id)
        .filter(a => ctx.kit.ATTENDED.includes(ctx.kit.statusOf(a))).length;
      if (!present) continue;
      for (const p of ctx.db.t('polls').where(p => p.sessionId === s.id)) {
        const n = ctx.db.t('poll_responses').count(x => x.pollId === p.id);
        const rate = (100 * n) / present;
        if (rate < th)
          rows.push({
            title: ctx.kit.cls(s).title,
            poll: p.title,
            responses: n,
            present,
            ratePct: round(rate, 1),
          });
      }
    }
    rows.sort((a, b) => a.ratePct - b.ratePct);
    return { rows, summary: `${rows.length} poll(s) below ${th}% response.` };
  },
});
