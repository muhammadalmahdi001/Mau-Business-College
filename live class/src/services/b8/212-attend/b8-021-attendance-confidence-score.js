// B8-021: 0–100 confidence per attendance record from gaps, technical gap time, multiple devices, low coverage and manual changes.
import { rpt, round } from '../../../lib/b8.js';
export const confidence = (ctx, s, a) => {
  const c = a.computed || {};
  const dur = Math.max(1, (s.actualEnd || s.plannedEnd) - (s.actualStart || s.plannedStart));
  const f = [];
  let sc = 100;
  const pen = (n, why) => {
    if (n > 0) {
      sc -= n;
      f.push(`${why} −${round(n, 1)}`);
    }
  };
  pen(Math.min(25, (c.gaps || 0) * 5), `${c.gaps || 0} gap(s)`);
  pen(Math.min(25, (100 * (c.technicalGapMs || 0)) / dur), 'technical gap time');
  pen(c.multiDevice > 1 ? 15 : 0, 'several devices');
  const cov = (c.attendedMs || 0) / dur;
  pen(cov < 0.5 ? 15 : 0, 'under half the class present');
  pen(
    ctx.db.t('att_corrections').count(x => x.attendanceId === a.id && x.status === 'approved') ? 10 : 0,
    'manually corrected',
  );
  return { score: Math.max(0, round(sc, 1)), factors: f };
};
export default rpt({
  id: 'attendance-confidence-score',
  code: 'B8-021',
  group: 'attend8',
  order: 1107,
  scope: 'session',
  who: ['teaching'],
  path: '/api/v1/sessions/:sid/b8/attendance-confidence',
  need: { need: 'teaching' },
  name: 'Attendance confidence score: how trustworthy each attendance record is',
  summary:
    'Starts at 100 and subtracts 5 per gap (max 25), the technical-gap share of the class (max 25), 15 for several devices, 15 when under half the class was present, and 10 when a correction was approved. Lowest scores first, with the reasons.',
  cols: [
    { key: 'name', label: 'Student' },
    { key: 'status', label: 'Status' },
    { key: 'score', label: 'Confidence' },
    { key: 'why', label: 'Reasons' },
  ],
  run(ctx, r) {
    const rows = ctx.kit
      .attendanceOf(r.session.id)
      .map(a => {
        const x = confidence(ctx, r.session, a);
        return {
          name: ctx.kit.userName(a.userId),
          status: ctx.kit.statusOf(a),
          score: x.score,
          why: x.factors.join('; ') || '—',
        };
      })
      .sort((a, b) => a.score - b.score);
    return { rows, summary: `${rows.filter(x => x.score < 70).length} record(s) below 70.` };
  },
});
