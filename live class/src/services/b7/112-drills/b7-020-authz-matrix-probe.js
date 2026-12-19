// B7-020: calls every parameter-free and session-scoped GET route as nobody, a student, and an unrelated trainer, and reports any that answer more than their declared requirement allows.
import { svc, act, drillCols, tokenFor, selfCall, b7t } from '../../../lib/b7.js';
const STUDENT_BARRED = new Set(['admin', 'auditor', 'staff', 'lead', 'teaching']);
const TRAINER_BARRED = new Set(['admin', 'auditor']);
export default svc({
  id: 'authz-matrix-probe',
  code: 'B7-020',
  group: 'drill7',
  order: 827,
  who: ['admin'],
  name: 'Authorization matrix probe: every GET route tried as anonymous, student and unrelated trainer against its declared requirement',
  summary:
    'For each GET route that is not public: anonymous callers must get 401; a student outside the sample class must get 401/403 on admin, auditor and staff routes; a trainer who is not the lead must be refused admin and auditor routes. Mutating routes are never called. Any route that answers 200 where it should refuse is listed.',
  actions: [
    act(
      'run',
      'Run the probe',
      'POST',
      '/api/v1/b7/drill/authz-matrix',
      {
        type: 'table',
        rows: 'violations',
        cols: [
          { key: 'route', label: 'Route' },
          { key: 'as', label: 'As' },
          { key: 'need', label: 'Declared need' },
          { key: 'status', label: 'Answer' },
        ],
        note: 'summary',
      },
      { who: ['admin'] },
    ),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b7/drill/authz-matrix', { need: 'admin' }, async r => {
      const sess = ctx.db
        .t('sessions')
        .all()
        .find(s => ctx.db.t('classes').get(s.classId)?.cohortId === 'C2026-ICT');
      const stud = tokenFor(ctx, 'ST030'),
        other = tokenFor(ctx, 'TR002');
      let tried = 0;
      const violations = [];
      for (const rt of ctx.routeTable) {
        if (rt.method !== 'GET' || rt.opts.public || rt.opts.stream) continue;
        if (/\/b7\/(drill|ui-contract)|\/b7\/ops\/readiness/.test(rt.p)) continue;
        let p = rt.p;
        if (p.includes(':sid')) {
          if (!sess) continue;
          p = p.replace(':sid', sess.id);
        }
        if (/:[a-zA-Z]+/.test(p)) continue;
        const need = rt.opts.need || 'any';
        const probe = async (label, tok, expectRefuse) => {
          tried++;
          const x = await selfCall(ctx, tok, 'GET', p);
          if (expectRefuse && x.status === 200)
            violations.push({ route: rt.p, as: label, need, status: x.status });
          if (x.status >= 500)
            violations.push({ route: rt.p, as: label + ' (server error)', need, status: x.status });
        };
        await probe('anonymous', null, true);
        if (STUDENT_BARRED.has(need)) await probe('student', stud, true);
        if (TRAINER_BARRED.has(need) && sess) await probe('other trainer', other, true);
      }
      const out = {
        tried,
        violations,
        summary: violations.length
          ? `${violations.length} violation(s) in ${tried} probes`
          : `No violations in ${tried} probes`,
      };
      b7t(ctx)('authz_runs').insert({ at: Date.now(), tried, violations: violations.length });
      ctx.log.audit(r, 'b7.drill.authz-matrix', { tried, violations: violations.length });
      return out;
    });
  },
});
