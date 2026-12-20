// B9-016: after an excused absence, did the student come back to the next classes? Students who did not are listed.
import { rpt, needCohortId, startOf, lp, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'excuse-follow-through',
  code: 'B9-016',
  group: 'attend9',
  order: 2016,
  path: '/api/v1/b9/attend/excuse-follow-through',
  name: 'Excuse follow-through: excused once, then never seen again',
  summary:
    'For each excused absence the next N classes of the cohort (default 2) are checked. If the student attended none of them, the excusal was followed by a drop-out pattern and the student is listed with the excusal date and how many classes have passed since. Only excusals followed by at least N held classes are judged.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'next', label: 'Next N classes', type: 'number', default: 2, optional: true },
  ],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'excusedOn', label: 'Excused on' },
    { key: 'classesSince', label: 'Classes since' },
    { key: 'attendedSince', label: 'Attended since' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r),
      n = clamp(r.query.next, 2, 1, 10);
    const M = ctx.kit.matrix({ cohortId: id });
    const rows = [];
    for (const u of M.students) {
      M.sessions.forEach((s, i) => {
        if (M.status(s.id, u) !== 'excused') return;
        const after = M.sessions.slice(i + 1, i + 1 + n);
        if (after.length < n) return;
        if (after.some(x => ctx.kit.ATTENDED.includes(M.status(x.id, u)))) return;
        const rest = M.sessions.slice(i + 1);
        rows.push({
          student: ctx.kit.userName(u),
          excusedOn: lp(startOf(s)).key,
          classesSince: rest.length,
          attendedSince: rest.filter(x => ctx.kit.ATTENDED.includes(M.status(x.id, u))).length,
        });
      });
    }
    rows.sort((a, b) => a.attendedSince - b.attendedSince || b.classesSince - a.classesSince);
    return { rows, summary: `${rows.length} excusal(s) not followed by a return.` };
  },
});
