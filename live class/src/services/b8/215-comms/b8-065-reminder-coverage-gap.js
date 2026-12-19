// B8-065: classes starting soon where some enrolled students received no notification about that class at all.
import { watched, clamp } from '../../../lib/b8.js';
export default watched({
  id: 'reminder-coverage-gap',
  code: 'B8-065',
  group: 'comms8',
  order: 1409,
  alert: 'comms.coverage_gap',
  path: '/api/v1/b8/comms/coverage-gap',
  name: 'Reminder coverage gap: students a class reminder never reached',
  summary:
    'For classes starting within the next N hours (default 24), lists enrolled students who have no notification linked to that class. A gap means the reminder fan-out missed the person (late enrolment, a skipped job or a suppressed message). Counts and names are given per class.',
  fields: [{ name: 'hours', label: 'Starting within (h)', type: 'number', default: 24, optional: true }],
  cols: [
    { key: 'title', label: 'Class' },
    { key: 'roster', label: 'Roster' },
    { key: 'missed', label: 'Not notified' },
    { key: 'names', label: 'Students' },
  ],
  run(ctx, r) {
    const now = Date.now(),
      to = now + clamp(r.query.hours, 24, 1, 168) * 3600000;
    const rows = [];
    for (const s of ctx.db
      .t('sessions')
      .where(s => ['scheduled', 'open'].includes(s.status) && s.plannedStart > now && s.plannedStart <= to)) {
      const roster = ctx.kit.rosterOf(s).filter(u => ctx.kit.user(u)?.role === 'student');
      const got = new Set(
        ctx.db
          .t('notifications')
          .where(n => n.sessionId === s.id)
          .map(n => n.userId),
      );
      const miss = roster.filter(u => !got.has(u));
      if (miss.length)
        rows.push({
          sessionId: s.id,
          title: ctx.kit.cls(s).title,
          roster: roster.length,
          missed: miss.length,
          names: miss
            .slice(0, 10)
            .map(u => ctx.kit.userName(u))
            .join(', '),
        });
    }
    return { rows, summary: `${rows.length} class(es) with a reminder gap.` };
  },
});
