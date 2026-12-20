export default {
  id: 'conflict-detection',
  order: 9,
  codes: {
    'LC-038': ['B', 'Exclusive room conflict detection'],
    'LC-039': ['B', 'Trainer timetable conflict detection'],
    'LC-040': ['B', 'Student timetable conflict detection (shared students across cohorts)'],
  },
  init(ctx) {
    const live = s => !['cancelled', 'ended', 'archived'].includes(s.status);
    const overlap = (a, s, e) => a.plannedStart < e && s < a.plannedEnd;
    const sessions = () => ctx.db.t('sessions').all().filter(live);
    const cls = id => ctx.db.t('classes').get(id);
    ctx.conflictChecks.push(({ leadId, coIds = [], start, end, exclude }) =>
      sessions()
        .filter(s => s.id !== exclude && overlap(s, start, end))
        .flatMap(s => {
          const c = cls(s.classId);
          const staff = [s.substituteLeadId || c.leadId, ...c.coIds];
          return [leadId, ...coIds]
            .filter(u => staff.includes(u))
            .map(u => ({ kind: 'trainer', userId: u, sessionId: s.id, title: c.title }));
        }),
    );
    ctx.conflictChecks.push(({ cohortId, start, end, exclude }) => {
      const mine = new Set(ctx.portal.cohortMembers(cohortId));
      return sessions()
        .filter(s => s.id !== exclude && overlap(s, start, end))
        .flatMap(s => {
          const c = cls(s.classId);
          const shared = ctx.portal.cohortMembers(c.cohortId).filter(x => mine.has(x));
          return shared.length
            ? [{ kind: 'student', sessionId: s.id, title: c.title, sharedStudents: shared.length }]
            : [];
        });
    });
    ctx.conflictChecks.push(({ roomId, start, end, exclude }) =>
      !roomId
        ? []
        : sessions()
            .filter(s => s.id !== exclude && overlap(s, start, end) && cls(s.classId).roomId === roomId)
            .map(s => ({ kind: 'room', roomId, sessionId: s.id, title: cls(s.classId).title })),
    );
    ctx.conflicts = { find: q => ctx.conflictChecks.flatMap(f => f(q)) };
  },
};
