// B5-071: recordings whose length differs a lot from the class's real duration — a sign of lost chunks or a recorder started late or stopped early.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'recording-length-mismatch',
  code: 'B5-071',
  group: 'quality2',
  order: 402,
  who: ['admin'],
  name: 'Recording length mismatch: recording vs actual class duration',
  summary:
    'For complete or incomplete recordings of ended classes: recording length ÷ (actual end − actual start). Outside the tolerance band (default 30%) is flagged, with the ratio and the number of missing chunks if known.',
  actions: [
    get(
      'Scan',
      '/api/v1/b5/quality/recording-length',
      tbl(
        'rows',
        'title|Class',
        'classMin|Class min',
        'recMin|Recording min',
        'ratio|Ratio',
        'state|State',
        'missing|Missing chunks',
      ),
      { fields: [F.num('tol', 'Tolerance %', 30)] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/quality/recording-length', { need: 'admin' }, r => {
      const tol = Math.max(1, Number(r.query.tol) || 30) / 100;
      const rows = [];
      for (const x of ctx.db
        .t('recordings')
        .where(x => ['complete', 'incomplete'].includes(x.state) && x.durationMs > 0)) {
        const s = ctx.db.t('sessions').get(x.sessionId);
        if (!s?.actualStart || !s.actualEnd) continue;
        const cm = (s.actualEnd - s.actualStart) / 60000;
        if (cm <= 0) continue;
        const ratio = x.durationMs / 60000 / cm;
        if (Math.abs(1 - ratio) > tol)
          rows.push({
            title: ctx.kit.cls(s).title,
            classMin: Math.round(cm),
            recMin: Math.round(x.durationMs / 60000),
            ratio: Math.round(ratio * 100) / 100,
            state: x.state,
            missing: (x.missing || []).length,
          });
      }
      return {
        tolerancePct: tol * 100,
        rows: rows.sort((a, b) => Math.abs(1 - b.ratio) - Math.abs(1 - a.ratio)),
      };
    });
  },
});
