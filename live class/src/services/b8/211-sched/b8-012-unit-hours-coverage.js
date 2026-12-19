// B8-012: delivered + planned hours per unit against a target, with the shortfall.
import { rpt, clamp, hrs } from '../../../lib/b8.js';
export default rpt({
  id: 'unit-hours-coverage',
  code: 'B8-012',
  group: 'sched8',
  order: 1012,
  path: '/api/v1/b8/sched/unit-hours',
  name: 'Unit hours coverage: delivered and planned hours per unit against the required hours',
  summary:
    'Delivered hours come from actual start/end of ended classes, planned hours from upcoming ones. Targets are given as JSON {"UNITID":40}; units without a target are listed without a shortfall.',
  fields: [
    { name: 'targets', label: 'Targets JSON', type: 'text', default: '{}', optional: true },
    { name: 'cohortId', label: 'Cohort (optional)', type: 'text', optional: true },
  ],
  cols: [
    { key: 'unitId', label: 'Unit' },
    { key: 'delivered', label: 'Delivered h' },
    { key: 'planned', label: 'Planned h' },
    { key: 'target', label: 'Target h' },
    { key: 'shortfall', label: 'Shortfall h' },
  ],
  run(ctx, r) {
    let T = {};
    try {
      T = JSON.parse(r.query.targets || '{}');
    } catch {
      throw new ctx.HttpError(400, 'bad_targets_json');
    }
    const m = new Map();
    for (const s of ctx.db.t('sessions').all()) {
      const c = ctx.kit.cls(s);
      if (!c || s.status === 'cancelled' || (r.query.cohortId && c.cohortId !== r.query.cohortId)) continue;
      if (r.user.role !== 'admin' && !ctx.kit.canSeeCohort(r.user, c.cohortId)) continue;
      const x = m.get(c.unitId) || { unitId: c.unitId, d: 0, p: 0 };
      if (s.actualStart && s.actualEnd) x.d += s.actualEnd - s.actualStart;
      else if (s.plannedStart > Date.now() && s.status !== 'ended') x.p += s.plannedEnd - s.plannedStart;
      m.set(c.unitId, x);
    }
    const rows = [...m.values()].map(x => {
      const t = Number.isFinite(+T[x.unitId]) ? +T[x.unitId] : null;
      const tot = hrs(x.d) + hrs(x.p);
      return {
        unitId: x.unitId,
        delivered: hrs(x.d),
        planned: hrs(x.p),
        target: t,
        shortfall: t === null ? null : Math.max(0, Math.round((t - tot) * 100) / 100),
      };
    });
    return { rows, summary: `${rows.filter(x => x.shortfall > 0).length} unit(s) short of target.` };
  },
});
