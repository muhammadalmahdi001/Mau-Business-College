// B4-109: how attendance corrections are being decided: volumes, approval rate and decision time per decider, with outliers.
import { svc, get, tbl } from '../../../lib/b4.js';
export default svc({
  id: 'correction-audit-report',
  code: 'B4-109',
  group: 'reports2',
  order: 372,
  who: ['admin', 'auditor'],
  name: 'Correction audit report: approval rate and decision time per decider',
  summary:
    'For decided attendance corrections: count, approval share and median hours from request to decision per person who decided. A decider whose approval share is 20+ points from the overall share (with at least 10 decisions) is marked an outlier, which is a prompt to sample their decisions, not a finding.',
  actions: [
    get(
      'Report',
      '/api/v1/b4/reports/corrections',
      tbl(
        'deciders',
        'name|Decider',
        'decisions|Decisions',
        'approvedPct|Approved|pct',
        'medianHours|Median hours to decide',
        'outlier|Outlier|bool',
      ),
      { auto: true, note: 'summary' },
    ),
  ],
  init(ctx) {
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/reports/corrections', { need: 'any', roles: ['admin', 'auditor'] }, r => {
      const done = ctx.db
        .t('att_corrections')
        .where(c => ['approved', 'rejected'].includes(c.status) && c.decidedBy);
      const all = stats.pct(done.filter(c => c.status === 'approved').length, done.length);
      const by = new Map();
      for (const c of done) (by.get(c.decidedBy) || by.set(c.decidedBy, []).get(c.decidedBy)).push(c);
      const rows = [...by]
        .map(([id, l]) => {
          const ap = stats.pct(l.filter(c => c.status === 'approved').length, l.length);
          return {
            name: ctx.kit.userName(id),
            decisions: l.length,
            approvedPct: ap,
            medianHours: stats.round(stats.median(l.map(c => (c.decidedAt - c.createdAt) / 3600000)), 1),
            outlier: l.length >= 10 && Math.abs(ap - all) >= 20,
          };
        })
        .sort((a, c) => c.decisions - a.decisions);
      ctx.kit.audit(
        'b4.correction_report.viewed',
        { deciders: rows.length },
        { actorId: r.user.id, actorRole: r.user.role },
      );
      return {
        deciders: rows,
        summary: `${done.length} decided corrections, ${all ?? 'n/a'}% approved overall.`,
      };
    });
  },
});
