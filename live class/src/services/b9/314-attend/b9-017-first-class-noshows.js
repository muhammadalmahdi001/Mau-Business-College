// B9-017: students who missed the very first class of a cohort — and whether they ever came afterwards.
import { rpt, needCohortId } from '../../../lib/b9.js';
export default rpt({
  id: 'first-class-noshows',
  code: 'B9-017',
  group: 'attend9',
  order: 2017,
  path: '/api/v1/b9/attend/first-class-noshows',
  name: 'First-class no-shows: missed the opening class, came later or never',
  summary:
    'Looks at the earliest ended class of the cohort. Students marked absent there are listed with the number of later classes they attended and the first later class they came to, so “never started” can be told from “started late”. Excused absences are shown as excused.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'firstStatus', label: 'Opening class' },
    { key: 'laterAttended', label: 'Later classes attended' },
    { key: 'cameFirstOn', label: 'First attended', fmt: 'time' },
    { key: 'verdict', label: 'Verdict' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r);
    const M = ctx.kit.matrix({ cohortId: id });
    if (!M.sessions.length) return { rows: [], summary: 'No ended classes yet.' };
    const first = M.sessions[0];
    const rows = [];
    for (const u of M.students) {
      const st = M.status(first.id, u);
      if (!['absent', 'excused'].includes(st)) continue;
      const later = M.sessions.slice(1).filter(s => ctx.kit.ATTENDED.includes(M.status(s.id, u)));
      rows.push({
        student: ctx.kit.userName(u),
        firstStatus: st,
        laterAttended: later.length,
        cameFirstOn: later[0] ? later[0].actualStart || later[0].plannedStart : null,
        verdict: later.length
          ? 'started late'
          : M.sessions.length > 1
            ? 'never started'
            : 'too early to tell',
      });
    }
    rows.sort((a, b) => a.laterAttended - b.laterAttended);
    return {
      rows,
      summary: `${rows.length} student(s) missed the opening class; ${rows.filter(x => x.verdict === 'never started').length} never started.`,
    };
  },
});
