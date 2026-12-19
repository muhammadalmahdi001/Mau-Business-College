// B4-107: checks a cohort against configurable accreditation-style criteria and shows the numbers behind each pass or fail.
import { svc, get, tbl, F, lib } from '../../../lib/b4.js';
export default svc({
  id: 'accreditation-evidence-check',
  code: 'B4-107',
  group: 'reports2',
  order: 370,
  who: ['trainer', 'admin'],
  name: 'Accreditation evidence check: hours, attendance, assessment, recordings, feedback criteria',
  summary:
    'Criteria (thresholds adjustable): delivered ÷ planned contact hours of non-cancelled classes, mean attendance %, number of closed quizzes, share of ended classes with a complete recording, share of attendees who gave feedback. Each row shows value, threshold and pass/fail. Defaults are working targets, not a regulator’s rules.',
  actions: [
    get(
      'Check cohort',
      '/api/v1/b4/reports/accreditation',
      tbl('criteria', 'criterion|Criterion', 'value|Value', 'threshold|Threshold', 'pass|Pass|bool'),
      {
        fields: [
          F.cohort({}),
          F.num('hoursPct', 'Min delivered hours %', 90),
          F.num('attendancePct', 'Min mean attendance %', 75),
          F.num('quizzes', 'Min closed quizzes', 2),
          F.num('recordingPct', 'Min classes recorded %', 80),
          F.num('feedbackPct', 'Min feedback response %', 50),
        ],
        note: 'verdict',
      },
    ),
  ],
  init(ctx) {
    const D = lib(ctx);
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/b4/reports/accreditation', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const b = ctx.validate(r.query, {
        cohortId: 'str:1..40',
        hoursPct: 'num:0..100?',
        attendancePct: 'num:0..100?',
        quizzes: 'int:0..100?',
        recordingPct: 'num:0..100?',
        feedbackPct: 'num:0..100?',
      });
      ctx.kit.needCohort(r, b.cohortId);
      const all = ctx.kit.sessionsWhere(
        (s, c) => c.cohortId === b.cohortId && !['cancelled', 'draft'].includes(s.status),
      );
      const ended = D.endedOf(b.cohortId);
      const planned = all.reduce((a, s) => a + (s.plannedEnd - s.plannedStart), 0),
        delivered = ended.reduce(
          (a, s) =>
            a + (s.actualEnd && s.actualStart ? s.actualEnd - s.actualStart : s.plannedEnd - s.plannedStart),
          0,
        );
      const M = ctx.kit.matrix({ cohortId: b.cohortId });
      const rates = M.students.map(u => M.rate(u).pct).filter(v => v !== null);
      const ids = new Set(ended.map(s => s.id));
      const quizzes = ctx.db.t('quizzes').count(q => q.status === 'closed' && ids.has(q.sessionId));
      const rec = ended.filter(
        s => ctx.db.t('recordings').count(x => x.sessionId === s.id && x.state === 'complete') > 0,
      ).length;
      let att = 0,
        fb = 0;
      for (const s of ended) {
        const fs = new Set(
          ctx.db
            .t('feedback')
            .where(f => f.sessionId === s.id)
            .map(f => f.userId),
        );
        for (const a of ctx.kit.attendanceOf(s.id))
          if (D.attended(ctx.kit.statusOf(a))) {
            att++;
            if (fs.has(a.userId)) fb++;
          }
      }
      const row = (criterion, value, threshold, ok) => ({
        criterion,
        value: value === null ? 'n/a' : value,
        threshold,
        pass: value !== null && ok,
      });
      const hp = stats.pct(delivered, planned),
        ap = rates.length ? stats.round(stats.mean(rates), 1) : null,
        rp = stats.pct(rec, ended.length),
        fp = stats.pct(fb, att);
      const criteria = [
        row('Delivered contact hours %', hp, b.hoursPct ?? 90, hp >= (b.hoursPct ?? 90)),
        row('Mean attendance %', ap, b.attendancePct ?? 75, ap >= (b.attendancePct ?? 75)),
        row('Closed quizzes', quizzes, b.quizzes ?? 2, quizzes >= (b.quizzes ?? 2)),
        row('Classes with complete recording %', rp, b.recordingPct ?? 80, rp >= (b.recordingPct ?? 80)),
        row('Feedback response %', fp, b.feedbackPct ?? 50, fp >= (b.feedbackPct ?? 50)),
      ];
      ctx.kit.audit(
        'b4.accreditation.checked',
        { cohortId: b.cohortId },
        { actorId: r.user.id, actorRole: r.user.role },
      );
      return {
        criteria,
        verdict: `${criteria.filter(c => c.pass).length} of ${criteria.length} criteria met over ${ended.length} ended classes.`,
      };
    });
  },
});
