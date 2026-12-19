// B9-022: the last class each student attended and how many days ago; students unseen for N days are listed first.
import { rpt, needCohortId, startOf, clamp, studentsOf } from '../../../lib/b9.js';
export default rpt({
  id: 'last-seen',
  code: 'B9-022',
  group: 'attend9',
  order: 2022,
  path: '/api/v1/b9/attend/last-seen',
  name: 'Last seen: days since each student last attended a class',
  summary:
    'For every enrolled student the most recent class with a present, late or left-early record. Students unseen for the chosen number of days (default 14) are marked, with the number of classes held since then, so a short gap is not mistaken for dropping out.',
  fields: [
    { name: 'cohortId', label: 'Cohort', ref: 'cohorts' },
    { name: 'days', label: 'Unseen for (days)', type: 'number', default: 14, optional: true },
  ],
  cols: [
    { key: 'student', label: 'Student' },
    { key: 'lastSeen', label: 'Last attended', fmt: 'time' },
    { key: 'daysAgo', label: 'Days ago' },
    { key: 'classesSince', label: 'Classes since' },
    { key: 'flag', label: 'Flag' },
  ],
  run(ctx, r) {
    const id = needCohortId(ctx, r),
      th = clamp(r.query.days, 14, 1, 365),
      now = Date.now();
    const M = ctx.kit.matrix({ cohortId: id });
    const rows = [];
    for (const u of studentsOf(ctx, id)) {
      const mine = M.sessions.filter(s => ctx.kit.ATTENDED.includes(M.status(s.id, u)));
      const last = mine[mine.length - 1];
      const t = last ? startOf(last) : null;
      const since = last ? M.sessions.filter(s => startOf(s) > t).length : M.sessions.length;
      const days = t ? Math.floor((now - t) / 86400000) : null;
      rows.push({
        student: ctx.kit.userName(u),
        lastSeen: t,
        daysAgo: days,
        classesSince: since,
        flag: t === null ? 'never seen' : days >= th ? 'unseen ' + days + ' d' : '',
      });
    }
    rows.sort((a, b) => (b.daysAgo ?? 1e9) - (a.daysAgo ?? 1e9));
    return { rows, summary: `${rows.filter(x => x.flag).length} student(s) flagged.` };
  },
});
