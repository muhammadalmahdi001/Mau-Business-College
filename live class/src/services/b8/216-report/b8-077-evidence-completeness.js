// B8-077: per class, which of the four evidence types exist (attendance, assessment, materials, recording) across its held sessions.
import { rpt, pct } from '../../../lib/b8.js';
export const completeness = (ctx, cid) =>
  ctx.db
    .t('classes')
    .where(k => k.cohortId === cid)
    .map(k => {
      const held = ctx.db
        .t('sessions')
        .where(s => s.classId === k.id && ['ended', 'archived'].includes(s.status));
      const t = {
        attendance: s => ctx.db.t('attendance').count(a => a.sessionId === s.id) > 0,
        assessment: s => ctx.db.t('quizzes').count(q => q.sessionId === s.id && q.status !== 'draft') > 0,
        materials: s =>
          ctx.db.t('materials').count(m => m.sessionId === s.id && m.status === 'published') > 0,
        recording: s =>
          ctx.db
            .t('recordings')
            .count(
              x => x.sessionId === s.id && ['complete', 'ready', 'finalized', 'disposed'].includes(x.state),
            ) > 0,
      };
      const have = Object.fromEntries(Object.entries(t).map(([n, f]) => [n, held.filter(f).length]));
      const missing = Object.entries(have)
        .filter(([, v]) => v === 0)
        .map(([n]) => n);
      return {
        classId: k.id,
        title: k.title,
        unit: k.unitId || '–',
        held: held.length,
        evidencePct: held.length ? pct(Object.values(have).filter(v => v > 0).length, 4, 0) : null,
        attendance: have.attendance,
        assessment: have.assessment,
        materials: have.materials,
        recording: have.recording,
        missing: missing.join(', ') || '—',
      };
    });
export default rpt({
  id: 'evidence-completeness',
  code: 'B8-077',
  group: 'report8',
  order: 1507,
  path: '/api/v1/b8/reports/evidence-completeness',
  name: 'Evidence completeness: which classes lack attendance, assessment, materials or recordings',
  summary:
    'For each class of a cohort: held sessions, how many have attendance records, a published quiz, a published file and a recording (a disposed recording still counts: it existed), the share of the four evidence types present at least once, and the missing types by name. Classes with nothing held yet show no percentage.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'held', label: 'Held' },
    { key: 'evidencePct', label: 'Evidence %' },
    { key: 'missing', label: 'Missing' },
  ],
  run(ctx, r) {
    const cid = String(r.query.cohortId || '');
    if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
    ctx.kit.needCohort(r, cid);
    const rows = completeness(ctx, cid).sort((a, b) => (a.evidencePct ?? 101) - (b.evidencePct ?? 101));
    return {
      rows,
      summary: `${rows.filter(x => x.evidencePct !== null && x.evidencePct < 100).length} class(es) with missing evidence.`,
    };
  },
});
