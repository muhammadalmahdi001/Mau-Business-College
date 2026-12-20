// B3-052: current and longest run of consecutive attended classes per student (excused and pending-review classes neither extend nor break a run).
export default {
  id: 'attendance-streaks',
  order: 130.1,
  group: 'attendance',
  codes: { 'B3-052': ['B', 'Attendance streaks: current and longest consecutive attended classes'] },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin', 'student'],
    title: 'Attendance streaks',
    summary:
      'Chronological over ended classes of the cohort. Absent breaks a streak; excused/pending review are skipped.',
    actions: [
      {
        id: 'run',
        label: 'Streaks',
        method: 'GET',
        path: '/api/v1/b3/attendance/streaks',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: {
          type: 'table',
          rows: 'students',
          cols: [
            { key: 'name', label: 'Student' },
            { key: 'current', label: 'Current' },
            { key: 'longest', label: 'Longest' },
            { key: 'classes', label: 'Classes counted' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b3/attendance/streaks',
      { need: 'any', roles: ['trainer', 'admin', 'student'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        const only = ctx.kit.studentScope(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const out = [];
        for (const uid of M.students) {
          if (only && !only.includes(uid)) continue;
          let cur = 0,
            best = 0,
            n = 0;
          for (const s of M.sessions) {
            const st = M.status(s.id, uid);
            if (ctx.kit.ATTENDED.includes(st)) {
              cur++;
              n++;
              best = Math.max(best, cur);
            } else if (st === 'absent') {
              cur = 0;
              n++;
            }
          }
          out.push({ userId: uid, name: ctx.kit.userName(uid), current: cur, longest: best, classes: n });
        }
        return { students: out.sort((a, c) => c.current - a.current) };
      },
    );
  },
};
