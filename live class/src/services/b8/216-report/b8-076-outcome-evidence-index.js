// B8-076: for each declared learning outcome of a class, the evidence that it was taught: sessions ticked, quizzes and files tagged to those sessions.
import { rpt } from '../../../lib/b8.js';
export default rpt({
  id: 'outcome-evidence-index',
  code: 'B8-076',
  group: 'report8',
  order: 1506,
  path: '/api/v1/b8/reports/outcome-evidence',
  name: 'Outcome evidence index: declared outcomes mapped to the sessions, quizzes and files that evidence them',
  summary:
    'For every class of a cohort and each declared outcome: the number of sessions at which the trainer ticked the outcome as covered, the quizzes run in those sessions and the published files attached to them. An outcome with zero sessions has no evidence and is listed first. Built for assessment-body audit packs.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'class', label: 'Class' },
    { key: 'outcome', label: 'Outcome' },
    { key: 'sessions', label: 'Sessions' },
    { key: 'quizzes', label: 'Quizzes' },
    { key: 'files', label: 'Files' },
  ],
  run(ctx, r) {
    const cid = String(r.query.cohortId || '');
    if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
    ctx.kit.needCohort(r, cid);
    const nm = d =>
      String(typeof d === 'object' ? d.name || d.outcome || '' : d)
        .trim()
        .toLowerCase();
    const rows = [];
    for (const k of ctx.db.t('classes').where(k => k.cohortId === cid && (k.outcomes || []).length)) {
      const ss = ctx.db.t('sessions').where(s => s.classId === k.id);
      for (const o of k.outcomes) {
        const hit = ss.filter(s =>
          (ctx.db.t('sstate').get(s.id + ':outcomes')?.v?.done || []).some(
            d => nm(d) === String(o).trim().toLowerCase(),
          ),
        );
        rows.push({
          class: k.title,
          outcome: String(o),
          sessions: hit.length,
          quizzes: ctx.db
            .t('quizzes')
            .count(q => hit.some(s => s.id === q.sessionId) && q.status !== 'draft'),
          files: ctx.db
            .t('materials')
            .count(m => hit.some(s => s.id === m.sessionId) && m.status === 'published'),
        });
      }
    }
    rows.sort((a, b) => a.sessions - b.sessions);
    return {
      rows,
      summary: `${rows.filter(x => !x.sessions).length} of ${rows.length} outcome(s) without evidence.`,
    };
  },
});
