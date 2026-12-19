// B9-059: printable plain-text absence notices for students with N or more absences in a cohort.
import { docSvc, needCohortId, clamp, startOf, lp } from '../../../lib/b9.js';
export default docSvc({
  id: 'absence-notices',
  code: 'B9-059',
  order: 2059,
  path: '/api/v1/b9/reports/absence-notices',
  file: 'absence-notices.txt',
  name: 'Absence notices: one printable letter per student with repeated absences',
  summary:
    'For every student of the cohort with at least the chosen number of unexcused absences (default 3) a short letter is generated listing the dates missed and the attendance rate, separated by form-feed characters so the file prints one letter per page. Unexcused means status absent; excused classes are never listed.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'minAbsences', label: 'At least N absences', type: 'number', default: 3, optional: true },
  ],
  build(ctx, r) {
    const id = needCohortId(ctx, r),
      min = clamp(r.query.minAbsences, 3, 1, 100),
      M = ctx.kit.matrix({ cohortId: id });
    const out = [];
    let n = 0;
    for (const u of M.students) {
      const dates = M.sessions.filter(s => M.status(s.id, u) === 'absent').map(s => lp(startOf(s)).key);
      if (dates.length < min) continue;
      n++;
      const rt = M.rate(u);
      out.push(
        `MAU BUSINESS COLLEGE — NOTICE OF ABSENCE\n\nTo: ${ctx.kit.userName(u)}   Cohort: ${id}\n\nOur records show ${dates.length} unexcused absence(s) from live classes:\n${dates.map(d => '  - ' + d).join('\n')}\n\nYour attendance so far is ${rt.pct}% of ${rt.counted} counted class(es).\nIf any of these records is wrong, or you had a good reason to be away, tell your trainer or use “Dispute” in the class record within 7 days.\n\nGenerated ${lp(Date.now()).key}`,
      );
    }
    return {
      body: out.join('\n\f\n'),
      type: 'text/plain; charset=utf-8',
      file: 'absence-notices.txt',
      summary: `${n} notice(s) for ${min}+ absences.`,
      facts: { notices: n },
    };
  },
});
