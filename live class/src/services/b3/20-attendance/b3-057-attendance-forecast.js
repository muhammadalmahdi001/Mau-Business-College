// B3-057: expected turnout for an upcoming class (exponential smoothing of the cohort's recent rates, same-weekday series preferred) with a capacity warning against the 21-person limit.
export default {
  id: 'attendance-forecast',
  order: 132.2,
  group: 'attendance',
  codes: { 'B3-057': ['B', 'Attendance forecast: smoothed turnout estimate with capacity warning'] },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Attendance forecast',
    summary:
      'Simple exponential smoothing (α 0.4) over previous classes of the same cohort; uses the same weekday if at least 3 exist. It is an estimate with a spread, not a promise.',
    actions: [
      {
        id: 'run',
        label: 'Forecast a class',
        method: 'GET',
        path: '/api/v1/b3/attendance/forecast',
        fields: [{ name: 'sessionId', label: 'Upcoming class', ref: 'sessions' }],
        render: { type: 'kv', fmt: { expectedPct: 'pct', lowPct: 'pct', highPct: 'pct' } },
      },
    ],
  },
  init(ctx) {
    const { stats, tz } = ctx.kit;
    ctx.route('GET', '/api/v1/b3/attendance/forecast', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { sessionId: 'str:1..64' });
      const s = ctx.kit.session(b.sessionId);
      ctx.kit.need(ctx.kit.mineOrAdmin(r, s), 403, 'staff_only');
      const cls = ctx.kit.cls(s);
      const M = ctx.kit.matrix({ cohortId: cls.cohortId, until: s.plannedStart });
      const series = list =>
        list
          .map(x => {
            const rs = M.students.map(u => M.status(x.id, u)).filter(st => ctx.kit.COUNTED.includes(st));
            return rs.length
              ? (100 * rs.filter(st => ctx.kit.ATTENDED.includes(st)).length) / rs.length
              : null;
          })
          .filter(v => v !== null);
      const wd = tz.parts(s.plannedStart).wd;
      const same = M.sessions.filter(x => tz.parts(x.plannedStart).wd === wd);
      const use = same.length >= 3 ? same : M.sessions;
      const ser = series(use);
      if (ser.length < 2)
        return {
          basis: 'insufficient_history',
          classesUsed: ser.length,
          note: 'Need at least 2 earlier classes for this cohort.',
        };
      const level = stats.ses(ser, 0.4).level,
        sd = stats.stdev(ser),
        size = ctx.kit.cohortUserIds(cls.cohortId).length;
      const exp = Math.round((size * level) / 100),
        hi = Math.min(size, Math.round((size * (level + sd)) / 100)),
        lo = Math.max(0, Math.round((size * (level - sd)) / 100));
      const staff = ctx.kit.staffIdsOf(s).length;
      return {
        basis: same.length >= 3 ? 'same weekday' : 'all classes',
        classesUsed: ser.length,
        cohortSize: size,
        expectedPct: stats.round(level, 1),
        lowPct: stats.round(Math.max(0, level - sd), 1),
        highPct: stats.round(Math.min(100, level + sd), 1),
        expectedStudents: exp,
        range: `${lo}–${hi}`,
        seats: ctx.cfg.hardLimit,
        capacityRisk: hi + staff > ctx.cfg.hardLimit,
        note:
          hi + staff > ctx.cfg.hardLimit
            ? 'High-end turnout plus staff could exceed the 21-person limit: expect a waitlist.'
            : 'Within capacity.',
      };
    });
  },
};
