// B9-018: students on the cohort roll with zero attended classes after N ended classes.
import { rpt, needCohortId, clamp, studentsOf } from '../../../lib/b9.js';
export default rpt({
  id: 'never-attended',
  code: 'B9-018',
  group: 'attend9',
  order: 2018,
  path: '/api/v1/b9/attend/never-attended',
  name: 'Never attended: enrolled students who have not been to a single class',
  summary:
    'Once the cohort has at least the chosen number of ended classes (default 3), every enrolled student with no present, late or left-early record is listed. Roll members who have no attendance record at all are included, because they were never even marked.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'minClasses', label: 'After at least N classes', type: 'number', default: 3, optional: true },
  ],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'counted', label: 'Counted classes' },
    { key: 'records', label: 'Records' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r),
      min = clamp(r.query.minClasses, 3, 1, 100);
    const M = ctx.kit.matrix({ cohortId: id });
    if (M.sessions.length < min)
      return { rows: [], summary: `Only ${M.sessions.length} ended class(es); threshold is ${min}.` };
    const rows = [];
    for (const u of studentsOf(ctx, id)) {
      const rt = M.rate(u);
      const recs = M.sessions.filter(s => M.status(s.id, u)).length;
      if (rt.attended === 0) rows.push({ student: ctx.kit.userName(u), counted: rt.counted, records: recs });
    }
    return { rows, summary: `${rows.length} enrolled student(s) never attended.` };
  },
});
