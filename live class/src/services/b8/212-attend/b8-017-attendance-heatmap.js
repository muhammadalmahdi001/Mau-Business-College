// B8-017: attendance rate by weekday and start hour for one cohort, with a server-drawn SVG grid.
import { rpt, lp, pct } from '../../../lib/b8.js';
export default rpt({
  id: 'attendance-heatmap',
  code: 'B8-017',
  group: 'attend8',
  order: 1103,
  path: '/api/v1/b8/attend/heatmap',
  name: 'Attendance heatmap: weekday × hour attendance rate for a cohort',
  summary:
    'Each ended class falls in the cell of its Nairobi weekday and start hour; the cell value is attended ÷ (attended + absent) over every student record in those classes. Returns the cells and an SVG picture (darker = lower attendance).',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'weekday', label: 'Day' },
    { key: 'hour', label: 'Hour' },
    { key: 'classes', label: 'Classes' },
    { key: 'attended', label: 'Attended' },
    { key: 'counted', label: 'Counted' },
    { key: 'ratePct', label: 'Rate %' },
  ],
  run(ctx, r) {
    const cid = String(r.query.cohortId || '');
    if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
    ctx.kit.needCohort(r, cid);
    const m = new Map();
    for (const s of ctx.kit.endedSessions({ cohortId: cid })) {
      const p = lp(s.actualStart || s.plannedStart),
        k = p.wd + '|' + p.hh;
      const x = m.get(k) || { wd: p.wd, hh: p.hh, classes: 0, attended: 0, counted: 0 };
      x.classes++;
      for (const a of ctx.kit.attendanceOf(s.id)) {
        const st = ctx.kit.statusOf(a);
        if (ctx.kit.ATTENDED.includes(st)) {
          x.attended++;
          x.counted++;
        } else if (st === 'absent') x.counted++;
      }
      m.set(k, x);
    }
    const D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const rows = [...m.values()]
      .sort((a, b) => a.wd - b.wd || a.hh - b.hh)
      .map(x => ({
        weekday: D[x.wd],
        hour: x.hh,
        classes: x.classes,
        attended: x.attended,
        counted: x.counted,
        ratePct: pct(x.attended, x.counted),
      }));
    const cells = rows
      .map(x => {
        const d = D.indexOf(x.weekday),
          v = x.ratePct ?? 0;
        return `<rect x="${40 + (x.hour - 6) * 22}" y="${20 + d * 22}" width="20" height="20" fill="hsl(210,70%,${Math.round(95 - v * 0.6)}%)"><title>${x.weekday} ${x.hour}:00 — ${v}%</title></rect>`;
      })
      .join('');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${40 + 18 * 22} 180" role="img" aria-label="Attendance by weekday and hour">${D.map((d, i) => `<text x="2" y="${35 + i * 22}" font-size="10">${d}</text>`).join('')}${cells}</svg>`;
    return { rows, svg, summary: `${rows.length} weekday-hour cell(s).` };
  },
});
