// B3-060: is each student on track for the minimum attendance required (e.g. to sit exams)? Shows the rate now, the best/worst reachable rate with remaining classes and how many more they must attend.
export default {
  id: 'attendance-eligibility',
  order: 133.2,
  group: 'attendance',
  codes: {
    'B3-060': ['B', 'Attendance eligibility: required % vs current, reachable and classes still needed'],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin', 'student'],
    title: 'Attendance eligibility',
    summary:
      'Required minimum % is set by an admin (default 80%). Counts attended ÷ (attended + absent) so far; remaining = upcoming classes of the cohort. Shows whether the target is still reachable.',
    actions: [
      {
        id: 'run',
        label: 'Eligibility',
        method: 'GET',
        path: '/api/v1/b3/attendance/eligibility',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: {
          type: 'table',
          rows: 'students',
          cols: [
            { key: 'name', label: 'Student' },
            { key: 'pct', label: 'Now', fmt: 'pct' },
            { key: 'needMore', label: 'Must attend of remaining' },
            { key: 'bestPct', label: 'Best case', fmt: 'pct' },
            { key: 'state', label: 'State' },
          ],
        },
        note: 'text',
      },
      {
        id: 'cfg',
        label: 'Set required %',
        who: ['admin'],
        method: 'PUT',
        path: '/api/v1/b3/attendance/eligibility/config',
        fields: [{ name: 'minPct', label: 'Required %', type: 'number', default: 80 }],
        render: { type: 'kv', path: 'config' },
      },
    ],
  },
  init(ctx) {
    const cfg = ctx.kit.cfg('attendance-eligibility', { minPct: 80 });
    ctx.route('PUT', '/api/v1/b3/attendance/eligibility/config', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { minPct: 'num:1..100' });
      const v = cfg.set(b);
      ctx.log.audit(r, 'b3.config.changed', { id: 'attendance-eligibility', after: v });
      return { config: v };
    });
    ctx.route(
      'GET',
      '/api/v1/b3/attendance/eligibility',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        const only = ctx.kit.studentScope(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const min = cfg.get().minPct;
        const remaining = ctx.kit.sessionsWhere(
          (s, c) => c.cohortId === b.cohortId && ['scheduled', 'open', 'live', 'paused'].includes(s.status),
        ).length;
        const out = [];
        for (const uid of M.students) {
          if (only && !only.includes(uid)) continue;
          const { attended, counted, pct } = M.rate(uid);
          const total = counted + remaining;
          const need = Math.max(0, Math.ceil((min / 100) * total - attended));
          const best = total ? Math.round((1000 * (attended + remaining)) / total) / 10 : null;
          const state =
            pct === null
              ? 'no data'
              : pct >= min && need <= 0
                ? 'on track'
                : need > remaining
                  ? 'cannot reach target'
                  : 'at risk';
          out.push({
            userId: uid,
            name: ctx.kit.userName(uid),
            attended,
            counted,
            pct,
            needMore: need > remaining ? `${need} (only ${remaining} left)` : `${need} of ${remaining}`,
            bestPct: best,
            state,
          });
        }
        return {
          students: out.sort((a, c) => (a.pct ?? 101) - (c.pct ?? 101)),
          text: `Required ${min}%. ${remaining} class(es) remaining for this cohort.`,
        };
      },
    );
  },
};
