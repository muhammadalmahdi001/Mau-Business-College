// B3-110: one-page cohort report card: roster size, classes held, attendance rate, at-risk count, quiz average, feedback average and engagement average, each with its basis.
export default {
  id: 'cohort-report-card',
  order: 170.7,
  group: 'reports',
  codes: {
    'B3-110': [
      'B',
      'Cohort report card: attendance, at-risk, quiz, feedback, engagement with the basis stated',
    ],
  },
  ui: {
    scope: 'global',
    who: ['trainer', 'admin'],
    title: 'Cohort report card',
    summary:
      'Everything is computed over the cohort\'s ended classes. "At risk" uses the configured at-risk detector rule (below 70% over the last 6 classes, at least 3 counted).',
    actions: [
      {
        id: 'run',
        label: 'Report card',
        method: 'GET',
        path: '/api/v1/b3/reports/cohort-card',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: { type: 'kv' },
      },
      {
        id: 'pdf',
        label: 'As PDF',
        method: 'GET',
        path: '/api/v1/b3/reports/cohort-card.pdf',
        fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
        render: { type: 'download', file: 'cohort-card.pdf' },
      },
    ],
  },
  init(ctx) {
    const S = ctx.kit.stats;
    const card = cohortId => {
      const M = ctx.kit.matrix({ cohortId });
      const sids = new Set(M.sessions.map(s => s.id));
      const rates = M.students.map(u => M.rate(u, M.sessions)).filter(x => x.counted);
      const last = M.sessions.slice(-6);
      const risk =
        last.length >= 3
          ? M.students.filter(u => {
              const x = M.rate(u, last);
              return x.counted >= 3 && x.pct < 70;
            }).length
          : null;
      const q = ctx.db
        .t('quiz_attempts')
        .where(a => sids.has(a.sessionId) && a.submittedAt && a.max)
        .map(a => (a.score / a.max) * 100);
      const fb = ctx.db.t('feedback').where(f => sids.has(f.sessionId));
      const eng = M.students
        .map(u => ctx.b3.engagement?.studentAverage(u, [...sids]))
        .filter(x => x !== null && x !== undefined);
      return {
        cohortId,
        students: M.students.length,
        classesHeld: M.sessions.length,
        attendanceRatePct: rates.length ? S.round(S.mean(rates.map(x => x.pct)), 1) : '-',
        studentsAtRisk: risk ?? 'not enough classes (needs ≥3)',
        quizAttempts: q.length,
        quizAveragePct: q.length ? S.round(S.mean(q), 1) : '-',
        feedbackResponses: fb.length,
        feedbackClarityAvg:
          fb.length >= 3 ? S.round(S.mean(fb.map(x => x.clarity).filter(Number.isFinite)), 2) : '-',
        engagementAvg: eng.length ? S.round(S.mean(eng), 0) : '-',
        basis:
          'attendance = mean of per-student rates; quiz = mean of submitted attempts; engagement = mean of per-student class scores',
      };
    };
    ctx.route('GET', '/api/v1/b3/reports/cohort-card', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
      ctx.kit.needCohort(r, b.cohortId);
      return card(b.cohortId);
    });
    ctx.route(
      'GET',
      '/api/v1/b3/reports/cohort-card.pdf',
      { need: 'any', roles: ['trainer', 'admin'] },
      r => {
        const b = ctx.validate(r.query, { cohortId: 'str:1..40' });
        ctx.kit.needCohort(r, b.cohortId);
        const c = card(b.cohortId);
        ctx.kit.audit(
          'report.exported',
          { report: 'cohort-card.pdf', cohortId: b.cohortId },
          { actorId: r.user.id, actorRole: r.user.role },
        );
        return {
          __raw: {
            body: ctx.b3.pdf.build({
              title: `Cohort report card: ${b.cohortId}`,
              subtitle: `Generated ${new Date().toISOString().slice(0, 10)} by ${r.user.name}`,
              footer: 'Confidential',
              blocks: [
                {
                  type: 'kv',
                  pairs: Object.entries(c)
                    .filter(([k]) => k !== 'cohortId')
                    .map(([k, v]) => [k, String(v)]),
                },
              ],
            }),
            headers: {
              'content-type': 'application/pdf',
              'content-disposition': 'attachment; filename="cohort-card.pdf"',
            },
          },
        };
      },
    );
  },
};
