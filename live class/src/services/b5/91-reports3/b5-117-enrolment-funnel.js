// B5-117: per cohort funnel: enrolled → attended at least once → attended half → attended 80% → took a quiz.
import { svc, get, tbl, lib } from '../../../lib/b5.js';
export default svc({
  id: 'enrolment-funnel',
  code: 'B5-117',
  group: 'reports3',
  order: 523,
  who: ['trainer', 'admin'],
  name: 'Enrolment funnel: how many enrolled students reach each engagement level',
  summary:
    'For each cohort you may see: enrolled students; those who attended at least one class; with at least 50% attendance; with at least 80%; and who submitted at least one quiz. Shows the step-to-step drop, so the biggest leak is visible.',
  actions: [
    get(
      'Funnel',
      '/api/v1/b5/reports/enrolment-funnel',
      tbl(
        'rows',
        'cohortId|Cohort',
        'enrolled|Enrolled',
        'attended1|Attended ≥1',
        'half|≥50%',
        'eighty|≥80%',
        'quiz|Took a quiz',
        'biggestDrop|Biggest drop',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    ctx.route(
      'GET',
      '/api/v1/b5/reports/enrolment-funnel',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const rows = [];
        for (const co of D.visibleCohorts(r.user)) {
          const stu = D.students(co);
          if (!stu.length) continue;
          const M = ctx.kit.matrix({ cohortId: co });
          const ids = new Set(M.sessions.map(s => s.id));
          const quiz = new Set(
            ctx.db
              .t('quiz_attempts')
              .where(a => a.submittedAt && ids.has(a.sessionId))
              .map(a => a.userId),
          );
          const rates = stu.map(u => M.rate(u));
          const a1 = rates.filter(x => x.attended > 0).length,
            half = rates.filter(x => x.pct !== null && x.pct >= 50).length,
            e80 = rates.filter(x => x.pct !== null && x.pct >= 80).length,
            q = stu.filter(u => quiz.has(u)).length;
          const steps = [
            ['enrolled → attended', stu.length - a1],
            ['attended → ≥50%', a1 - half],
            ['≥50% → ≥80%', half - e80],
          ];
          rows.push({
            cohortId: co,
            enrolled: stu.length,
            attended1: a1,
            half,
            eighty: e80,
            quiz: q,
            biggestDrop: steps.sort((a, b) => b[1] - a[1])[0].join(': '),
          });
        }
        return { rows };
      },
    );
  },
});
