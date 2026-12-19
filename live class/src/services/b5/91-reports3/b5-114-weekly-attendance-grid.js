// B5-114: students × ISO weeks grid of attended/counted classes for a cohort, shown as a table and downloadable as CSV with spreadsheet-formula protection.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'weekly-attendance-grid',
  code: 'B5-114',
  group: 'reports3',
  order: 520,
  who: ['trainer', 'admin'],
  name: 'Weekly attendance grid with CSV download',
  summary:
    'One row per student; each ISO week shows attended/counted (for example 2/3). The CSV route returns every week as its own column and guards cells that start with =, +, − or @ so opening it in a spreadsheet cannot run formulas.',
  actions: [
    get(
      'Grid',
      '/api/v1/b5/reports/attendance-grid',
      tbl('rows', 'name|Student', 'weeks|Weeks (attended/counted)', 'total|Total'),
      { fields: [F.cohort({})] },
    ),
  ],
  init(ctx) {
    const build = co => {
      const M = ctx.kit.matrix({ cohortId: co });
      const weeks = [
        ...new Set(M.sessions.map(s => ctx.kit.tz.weekKey(s.actualStart || s.plannedStart))),
      ].sort();
      const rows = M.students
        .map(u => {
          const cell = {};
          let A = 0,
            N = 0;
          for (const w of weeks) {
            let a = 0,
              n = 0;
            for (const s of M.sessions) {
              if (ctx.kit.tz.weekKey(s.actualStart || s.plannedStart) !== w) continue;
              const st = M.status(s.id, u);
              if (ctx.kit.ATTENDED.includes(st)) {
                a++;
                n++;
              } else if (st === 'absent') n++;
            }
            cell[w] = n ? `${a}/${n}` : '';
            A += a;
            N += n;
          }
          return { name: ctx.kit.userName(u), cell, total: N ? `${A}/${N}` : '' };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      return { weeks, rows };
    };
    ctx.route(
      'GET',
      '/api/v1/b5/reports/attendance-grid',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        ctx.kit.needCohort(r, b.cohortId);
        const g = build(b.cohortId);
        return {
          weeks: g.weeks,
          rows: g.rows.map(x => ({
            name: x.name,
            weeks: g.weeks.map(w => `${w.slice(5)}: ${x.cell[w] || '–'}`).join('  '),
            total: x.total,
          })),
        };
      },
    );
    ctx.route(
      'GET',
      '/api/v1/b5/reports/attendance-grid/csv',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        ctx.kit.needCohort(r, b.cohortId);
        const g = build(b.cohortId);
        const rows = g.rows.map(x => ({
          Student: x.name,
          ...Object.fromEntries(g.weeks.map(w => [w, x.cell[w] || ''])),
          Total: x.total,
        }));
        ctx.log.audit(r, 'b5.report.grid_csv', { cohortId: b.cohortId, rows: rows.length });
        return {
          __raw: {
            body: ctx.kit.toCsv(rows, ['Student', ...g.weeks, 'Total']),
            headers: {
              'content-type': 'text/csv; charset=utf-8',
              'content-disposition': `attachment; filename="attendance-grid-${b.cohortId}.csv"`,
            },
          },
        };
      },
    );
  },
});
