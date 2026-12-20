// B3-108: universal CSV export of the attendance register with spreadsheet-formula neutralisation (cells starting = + - @ are prefixed), UTF-8 BOM for Excel, and an export record in the ledger.
import { toCsv } from '../../../core/kit.js';
export default {
  id: 'csv-safe-export',
  order: 170.5,
  group: 'reports',
  codes: { 'B3-108': ['B', 'CSV safe export: formula-injection guard, UTF-8 BOM, ledger record'] },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'CSV export (safe)',
    summary:
      'Long-format attendance (one row per student per class). Names or notes that start with = + - or @ are prefixed with an apostrophe so Excel never runs them as a formula.',
    actions: [
      {
        id: 'csv',
        label: 'Download CSV',
        method: 'GET',
        path: '/api/v1/b3/reports/attendance-long.csv',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: { type: 'download', file: 'attendance-long.csv' },
      },
    ],
  },
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b3/reports/attendance-long.csv',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        ctx.kit.needCohort(r, b.cohortId);
        const M = ctx.kit.matrix({ cohortId: b.cohortId });
        const rows = [];
        for (const s of M.sessions)
          for (const uid of M.students)
            rows.push({
              cohort: b.cohortId,
              class: ctx.kit.cls(s)?.title,
              date: ctx.kit.tz.dayKey(s.actualStart || s.plannedStart),
              sessionId: s.id,
              studentId: ctx.kit.user(uid)?.externalId,
              student: ctx.kit.userName(uid),
              status: M.status(s.id, uid) || 'no record',
            });
        ctx.kit.audit(
          'report.exported',
          { report: 'attendance-long.csv', cohortId: b.cohortId, rows: rows.length },
          { actorId: r.user.id, actorRole: r.user.role },
        );
        return {
          __raw: {
            body:
              '﻿' + toCsv(rows, ['cohort', 'class', 'date', 'sessionId', 'studentId', 'student', 'status']),
            headers: {
              'content-type': 'text/csv; charset=utf-8',
              'content-disposition': `attachment; filename="attendance-long-${b.cohortId}.csv"`,
            },
          },
        };
      },
    );
  },
};
