// B3-056: when do late arrivals concentrate? Late rate by weekday and by class start hour for a cohort, with the worst slot named.
export default {
  id: 'lateness-pattern',
  order: 132.1,
  group: 'attendance',
  codes: { 'B3-056': ['B', 'Lateness pattern: late-arrival rate by weekday and start hour'] },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Lateness pattern',
    summary:
      'Late = status "late". Groups attended records by Nairobi weekday and start hour; slots with fewer than 5 records are marked low-sample.',
    actions: [
      {
        id: 'run',
        label: 'Pattern',
        method: 'GET',
        path: '/api/v1/b3/attendance/lateness-pattern',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: {
          type: 'table',
          rows: 'slots',
          cols: [
            { key: 'slot', label: 'Slot' },
            { key: 'records', label: 'Records' },
            { key: 'latePct', label: 'Late', fmt: 'pct' },
            { key: 'low', label: 'Low sample', fmt: 'bool' },
          ],
        },
        note: 'text',
      },
    ],
  },
  init(ctx) {
    const { stats, tz } = ctx.kit;
    ctx.route(
      'GET',
      '/api/v1/b3/attendance/lateness-pattern',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        ctx.kit.needCohort(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const m = new Map();
        for (const s of M.sessions) {
          const p = tz.parts(s.plannedStart);
          for (const [key] of [[`${tz.WD[p.wd]}`], [`${String(p.hh).padStart(2, '0')}:00`]]) {
            const e = m.get(key) || { slot: key, n: 0, late: 0 };
            for (const uid of M.students) {
              const st = M.status(s.id, uid);
              if (ctx.kit.ATTENDED.includes(st)) {
                e.n++;
                if (st === 'late') e.late++;
              }
            }
            m.set(key, e);
          }
        }
        const slots = [...m.values()]
          .filter(x => x.n)
          .map(x => ({ slot: x.slot, records: x.n, latePct: stats.pct(x.late, x.n), low: x.n < 5 }))
          .sort((a, c) => c.latePct - a.latePct);
        const worst = slots.find(x => !x.low);
        return {
          slots,
          text: worst
            ? `Highest late rate (adequate sample): ${worst.slot} at ${worst.latePct}%.`
            : 'Not enough data per slot yet.',
        };
      },
    );
  },
};
