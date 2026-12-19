// B6-089: lists everything that is not fully done, straight from the registry: partial items with their stated limit and code-complete items with the test that is still owed.
import { svc, get, tbl, F } from '../../../lib/b6.js';
export default svc({
  id: 'unfinished-register',
  code: 'B6-089',
  group: 'docs6',
  order: 754,
  who: ['admin', 'auditor'],
  name: 'Unfinished and blocked-work register generated from the registry',
  closes: {
    'LC-615': ['B', 'Unfinished work and untested items listed automatically with their stated limits'],
  },
  summary:
    'P rows state what is missing; K rows state exactly which test needs which tool. Nothing is hand-edited, so this list and the register page always agree.',
  actions: [
    get(
      'Unfinished',
      '/api/v1/b6/docs/unfinished',
      tbl('rows', 'code|Code', 'status|Status', 'name|Item', 'what|What is outstanding'),
      { auto: true, fields: [F.text('prefix', 'Code prefix, e.g. B6-')] },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/docs/unfinished', { need: 'any', roles: ['admin', 'auditor'] }, r => {
      const b = ctx.validate(r.query, { prefix: 'str:0..8?' });
      const rows = Object.entries(ctx.registry)
        .filter(([c, v]) => v.status !== 'B' && (!b.prefix || c.startsWith(b.prefix)))
        .map(([code, v]) => ({
          code,
          status: v.status,
          name: v.name,
          what:
            v.note ||
            (v.status === 'K'
              ? 'Code complete; needs testing with tools not available in the build environment'
              : 'Partial'),
        }));
      return {
        rows,
        partial: rows.filter(x => x.status === 'P').length,
        untested: rows.filter(x => x.status === 'K').length,
      };
    });
  },
});
