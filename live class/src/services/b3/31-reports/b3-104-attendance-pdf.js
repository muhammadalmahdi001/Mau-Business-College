// B3-104: cohort attendance register as a PDF (one row per student, per-class P/L/A/E marks, rate), restricted to the cohort's staff, with the export written to the ledger.
export default {
  id: 'attendance-pdf',
  order: 170.1,
  group: 'reports',
  codes: {
    'B3-104': [
      'B',
      'Attendance PDF: cohort register with per-class marks and rates',
      'prints the last 12 classes as columns',
    ],
  },
  closes: { 'LC-223': ['B', 'Attendance export in CSV and PDF'] },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Attendance PDF',
    summary:
      'Register for one cohort. P = present, L = late, A = absent, E = excused, ? = pending review. Rate = attended ÷ (attended + absent). The last 12 ended classes are shown as columns; the rate covers all of them.',
    actions: [
      {
        id: 'pdf',
        label: 'Download PDF',
        method: 'GET',
        path: '/api/v1/b3/reports/attendance.pdf',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: { type: 'download', file: 'attendance.pdf' },
      },
    ],
  },
  init(ctx) {
    const mark = st =>
      ({ present: 'P', late: 'L', absent: 'A', excused: 'E', left_early: 'P', pending_review: '?' })[st] ||
      '-';
    ctx.route('GET', '/api/v1/b3/reports/attendance.pdf', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      const M = ctx.kit.matrix({ cohortId: b.cohortId });
      const last = M.sessions.slice(-12);
      const rows = M.students
        .map(uid => {
          const rate = M.rate(uid, M.sessions);
          const o = {
            name: ctx.kit.userName(uid),
            ext: ctx.kit.user(uid)?.externalId || '',
            rate: rate.pct === null ? '-' : rate.pct + '%',
          };
          last.forEach((s, i) => {
            o['c' + i] = mark(M.status(s.id, uid));
          });
          return o;
        })
        .sort((a, c) => (a.name < c.name ? -1 : 1));
      const cols = [
        { key: 'name', label: 'Student', w: 4 },
        { key: 'ext', label: 'ID', w: 2 },
        ...last.map((s, i) => ({
          key: 'c' + i,
          label: ctx.kit.tz.dayKey(s.actualStart || s.plannedStart).slice(5),
          w: 1,
        })),
        { key: 'rate', label: 'Rate', w: 1.3 },
      ];
      ctx.kit.audit(
        'report.exported',
        { report: 'attendance.pdf', cohortId: b.cohortId, rows: rows.length },
        { actorId: r.user.id, actorRole: r.user.role },
      );
      return {
        __raw: {
          body: ctx.b3.pdf.build({
            title: `Attendance register: ${b.cohortId}`,
            subtitle: `${M.sessions.length} ended classes counted. Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC by ${r.user.name}.`,
            footer: 'Confidential: staff use',
            blocks: [
              { type: 'table', cols, rows },
              {
                type: 'p',
                text: 'P present · L late · A absent · E excused · ? pending review · - no record. Rate = attended ÷ (attended + absent); excused and pending classes are not counted.',
              },
            ],
          }),
          headers: {
            'content-type': 'application/pdf',
            'content-disposition': `attachment; filename="attendance-${b.cohortId}.pdf"`,
          },
        },
      };
    });
  },
};
