// B7-074: an attendance-per-class bar chart for a cohort as a standalone SVG file, drawn on the server.
import { svc, get, F, xmlEsc, round, clip, nairobi } from '../../../lib/b7.js';
export const barSvg = (title, items, { w = 720, h = 320 } = {}) => {
  const L = 46,
    B = 70,
    T = 34,
    R = 12,
    pw = w - L - R,
    ph = h - T - B;
  const bw = items.length ? Math.min(46, pw / items.length - 8) : 20;
  const bars = items
    .map((it, i) => {
      const x = L + (pw / Math.max(1, items.length)) * (i + 0.5) - bw / 2;
      const hh = (ph * Math.max(0, Math.min(100, it.value))) / 100;
      const col = it.value >= 85 ? '#2e7d32' : it.value >= 70 ? '#f9a825' : '#c62828';
      return `<rect x="${x.toFixed(1)}" y="${(T + ph - hh).toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" fill="${col}"/><text x="${(x + bw / 2).toFixed(1)}" y="${(T + ph - hh - 4).toFixed(1)}" font-size="10" text-anchor="middle">${round(it.value, 0)}</text><text transform="translate(${(x + bw / 2).toFixed(1)},${T + ph + 8}) rotate(40)" font-size="10">${xmlEsc(clip(it.label, 16))}</text>`;
    })
    .join('');
  const grid = [0, 25, 50, 75, 100]
    .map(
      g =>
        `<line x1="${L}" x2="${w - R}" y1="${T + ph - (ph * g) / 100}" y2="${T + ph - (ph * g) / 100}" stroke="#ddd"/><text x="${L - 6}" y="${T + ph - (ph * g) / 100 + 3}" font-size="10" text-anchor="end">${g}</text>`,
    )
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="system-ui,sans-serif"><rect width="100%" height="100%" fill="#fff"/><text x="${L}" y="20" font-size="14" font-weight="bold">${xmlEsc(title)}</text>${grid}${bars}</svg>`;
};
export default svc({
  id: 'svg-attendance-chart',
  code: 'B7-074',
  group: 'reports7',
  order: 922,
  who: ['trainer', 'admin'],
  name: 'Attendance chart (SVG): per-class attendance percentage for a cohort, drawn on the server',
  summary:
    'Draws one bar per ended class (up to the last 24) with the share of counted students who attended, coloured green at 85% and above, amber at 70%, red below. The file is standalone SVG, so it can be printed, inserted into a report, or opened in any browser.',
  actions: [
    get(
      'Download chart',
      '/api/v1/b7/charts/attendance.svg',
      { type: 'download', file: 'attendance.svg' },
      { fields: [F.cohort({ optional: false })] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b7/charts/attendance.svg', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const cohortId = r.query.cohortId;
      if (!cohortId) throw new ctx.HttpError(400, 'cohortId_required');
      ctx.kit.needCohort(r, cohortId);
      const items = ctx.kit
        .endedSessions({ cohortId })
        .slice(-24)
        .map(s => {
          const a = ctx.kit.attendanceOf(s.id);
          let n = 0,
            k = 0;
          for (const x of a) {
            const st = ctx.kit.statusOf(x);
            if (ctx.kit.COUNTED.includes(st)) {
              n++;
              if (ctx.kit.ATTENDED.includes(st)) k++;
            }
          }
          return {
            label:
              nairobi(s.actualStart || s.plannedStart)
                .toISOString()
                .slice(5, 10) +
              ' ' +
              (ctx.kit.cls(s)?.title || ''),
            value: n ? (100 * k) / n : 0,
          };
        });
      return {
        __raw: {
          status: 200,
          body: barSvg('Attendance % per class — ' + cohortId, items),
          headers: {
            'content-type': 'image/svg+xml; charset=utf-8',
            'content-disposition': 'attachment; filename="attendance.svg"',
          },
        },
      };
    });
  },
});
