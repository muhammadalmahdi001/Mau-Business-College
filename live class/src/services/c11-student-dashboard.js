export default {
  id: 'student-dashboard',
  order: 62,
  codes: {
    'LC-471': ['B', 'Student upcoming classes'],
    'LC-472': ['B', 'Joining availability computed per class'],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/dashboard/student', { need: 'any', roles: ['student'] }, r => {
      const all = ctx.views.forUser(r.user);
      const now = Date.now();
      return {
        upcoming: all
          .filter(s => s.plannedEnd > now && !['cancelled', 'archived', 'ended'].includes(s.status))
          .map(s => ({ ...s, canJoinNow: s.join.ok })),
        past: all.filter(s => ['ended'].includes(s.status)).reverse(),
      };
    });
  },
};
