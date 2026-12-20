// B3-107: cohort attendance as an Excel workbook: a register sheet (one column per ended class) and a summary sheet with counts and rate per student.
export default {
  id: 'attendance-xlsx',
  order: 170.4,
  group: 'reports',
  codes: { 'B3-107': ['B', 'Attendance Excel: register sheet + per-student summary with numeric rates'] },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Attendance Excel',
    summary:
      'Two sheets: Register (class columns, statuses as words) and Summary (attended, late, absent, excused, pending, rate % as a number you can sort and chart).',
    actions: [
      {
        id: 'xlsx',
        label: 'Download .xlsx',
        method: 'GET',
        path: '/api/v1/b3/reports/attendance.xlsx',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: { type: 'download', file: 'attendance.xlsx' },
      },
    ],
  },
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b3/reports/attendance.xlsx',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        ctx.kit.needCohort(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const label = s =>
          ctx.kit.tz.dayKey(s.actualStart || s.plannedStart) +
          ' ' +
          String(ctx.kit.cls(s)?.title || '').slice(0, 14);
        const reg = M.students.map(uid => {
          const o = { name: ctx.kit.userName(uid), id: ctx.kit.user(uid)?.externalId };
          M.sessions.forEach((s, i) => {
            o['c' + i] = M.status(s.id, uid) || '';
          });
          return o;
        });
        const sum = M.students.map(uid => {
          const c = {};
          for (const s of M.sessions) {
            const st = M.status(s.id, uid) || 'none';
            c[st] = (c[st] || 0) + 1;
          }
          const rt = M.rate(uid, M.sessions);
          return {
            name: ctx.kit.userName(uid),
            id: ctx.kit.user(uid)?.externalId,
            present: c.present || 0,
            late: c.late || 0,
            absent: c.absent || 0,
            excused: c.excused || 0,
            pending: c.pending_review || 0,
            ratePct: rt.pct,
          };
        });
        ctx.kit.audit(
          'report.exported',
          { report: 'attendance.xlsx', cohortId: b.cohortId, rows: reg.length },
          { actorId: r.user.id, actorRole: r.user.role },
        );
        return {
          __raw: {
            body: ctx.b3.xlsx.build([
              {
                name: 'Register',
                cols: [
                  { key: 'name', label: 'Student' },
                  { key: 'id', label: 'ID' },
                  ...M.sessions.map((s, i) => ({ key: 'c' + i, label: label(s) })),
                ],
                rows: reg,
              },
              {
                name: 'Summary',
                cols: [
                  'name:Student',
                  'id:ID',
                  'present:Present',
                  'late:Late',
                  'absent:Absent',
                  'excused:Excused',
                  'pending:Pending',
                  'ratePct:Rate %',
                ].map(x => {
                  const [key, label] = x.split(':');
                  return { key, label };
                }),
                rows: sum,
              },
            ]),
            headers: {
              'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'content-disposition': `attachment; filename="attendance-${b.cohortId}.xlsx"`,
            },
          },
        };
      },
    );
  },
};
