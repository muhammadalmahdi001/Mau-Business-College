// B9-085: the student’s own classes in the next 7 days with time, trainer, room status and number of published materials.
import { rpt, subject, cohortOfStudent, lp, nowOf, clamp } from '../../../lib/b9.js';
export default rpt({
  id: 'my-week-ahead',
  code: 'B9-085',
  group: 'student9',
  order: 2085,
  who: ['student', 'trainer', 'admin'],
  path: '/api/v1/b9/me/week-ahead',
  name: 'My week ahead: classes, trainers and materials for the next days',
  summary:
    'For the signed-in student (staff may pass a student id) every non-cancelled class of their cohort in the next days (default 7) with day, time, trainer and how many published files are already attached. Read-only; the timetable in the portal remains the master.',
  fields: [
    { name: 'days', label: 'Days', type: 'number', default: 7, optional: true },
    { name: 'studentId', label: 'Student id (staff only)', type: 'text', optional: true },
  ],
  cols: [
    { key: 'day', label: 'Day' },
    { key: 'time', label: 'Time' },
    { key: 'title', label: 'Class' },
    { key: 'lead', label: 'Trainer' },
    { key: 'materials', label: 'Files' },
  ],
  run(ctx, r) {
    const u = subject(ctx, r),
      now = nowOf(r),
      days = clamp(r.query.days, 7, 1, 60),
      cid = cohortOfStudent(ctx, u);
    if (!cid) return { rows: [], summary: 'Not enrolled in a cohort.' };
    const rows = ctx.db
      .t('sessions')
      .where(
        s =>
          !['cancelled', 'archived', 'ended'].includes(s.status) &&
          s.plannedEnd > now &&
          s.plannedStart < now + days * 86400000 &&
          ctx.kit.cls(s)?.cohortId === cid,
      )
      .sort((a, b) => a.plannedStart - b.plannedStart)
      .map(s => {
        const p = lp(s.plannedStart);
        return {
          day: p.key,
          time: `${String(p.hh).padStart(2, '0')}:${String(p.mm).padStart(2, '0')}`,
          title: ctx.kit.cls(s).title,
          lead: ctx.kit.userName(ctx.kit.leadIdOf(s)),
          materials: ctx.db.t('materials').count(m => m.sessionId === s.id && m.status === 'published'),
        };
      });
    return { rows, summary: `${rows.length} class(es) in the next ${days} day(s).` };
  },
});
