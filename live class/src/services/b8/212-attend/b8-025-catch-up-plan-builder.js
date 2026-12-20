// B8-025: for a student with missed classes, an ordered catch-up plan: replay, published materials, unanswered quizzes and the total study time.
import { rpt } from '../../../lib/b8.js';
export default rpt({
  id: 'catch-up-plan-builder',
  code: 'B8-025',
  group: 'attend8',
  order: 1111,
  path: '/api/v1/b8/attend/catch-up-plan',
  who: ['student', 'trainer', 'admin'],
  need: { need: 'any' },
  name: 'Catch-up plan builder: what a student must do to recover missed classes',
  summary:
    'Lists every absent class of the cohort, oldest first, with replay minutes, number of published files (5 minutes each) and quizzes not yet attempted (the quiz time limit or 10 minutes). Total study time is the sum. Students get their own plan; staff name a student.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'studentId', label: 'Student (staff)', ref: 'students', optional: true },
  ],
  cols: [
    { key: 'title', label: 'Missed class' },
    { key: 'date', label: 'Held', fmt: 'time' },
    { key: 'replayMin', label: 'Replay min' },
    { key: 'files', label: 'Files' },
    { key: 'quizzes', label: 'Quizzes to do' },
    { key: 'studyMin', label: 'Study min' },
  ],
  run(ctx, r) {
    const cid = String(r.query.cohortId || '');
    if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
    let uid = r.user.id;
    if (r.user.role === 'student')
      ctx.kit.need(ctx.portal.isEnrolled(r.user.externalId, cid), 403, 'not_enrolled');
    else {
      ctx.kit.needCohort(r, cid);
      uid = r.query.studentId;
      if (!ctx.kit.user(uid)) throw new ctx.HttpError(400, 'studentId_required');
    }
    const mx = ctx.kit.matrix({ cohortId: cid });
    const rows = [];
    for (const s of mx.sessions) {
      if (mx.status(s.id, uid) !== 'absent') continue;
      const rec = ctx.db.t('recordings').find(x => x.sessionId === s.id && x.state !== 'recording');
      const replayMs = rec ? Math.max(0, (rec.stoppedAt || rec.endedAt || rec.startedAt) - rec.startedAt) : 0;
      const replayMin = Math.round((replayMs || (rec ? s.actualEnd - s.actualStart : 0)) / 60000);
      const files = ctx.db.t('materials').count(m => m.sessionId === s.id && m.status === 'published');
      const qs = ctx.db
        .t('quizzes')
        .where(q => q.sessionId === s.id && q.kind !== 'quick' && q.status !== 'draft')
        .filter(
          q => !ctx.db.t('quiz_attempts').find(a => a.quizId === q.id && a.userId === uid && a.submittedAt),
        );
      const qMin = qs.reduce((x, q) => x + (q.timeLimitSec ? Math.ceil(q.timeLimitSec / 60) : 10), 0);
      rows.push({
        title: ctx.kit.cls(s).title,
        date: s.actualStart || s.plannedStart,
        replayMin,
        files,
        quizzes: qs.length,
        studyMin: replayMin + files * 5 + qMin,
      });
    }
    const total = rows.reduce((x, y) => x + y.studyMin, 0);
    return {
      rows,
      totalStudyMin: total,
      summary: rows.length
        ? `${rows.length} missed class(es), about ${Math.round(total / 6) / 10} hours of catch-up.`
        : 'No missed classes.',
    };
  },
});
