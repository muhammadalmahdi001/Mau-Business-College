export default {
  id: 'cohort-mapping',
  order: 8.5,
  codes: { 'LC-054': ['B', 'Course-unit and cohort mapping resolved from the portal adapter'] },
  init(ctx) {
    ctx.cohorts = {
      resolve(cohortId) {
        const c = ctx.portal.cohort(cohortId);
        if (!c) throw new ctx.HttpError(400, 'unknown_cohort');
        return c;
      },
    };
    ctx.route('GET', '/api/v1/cohorts', { need: 'any' }, r => ({
      cohorts:
        r.user.role === 'student'
          ? ctx.portal.cohortsOf(r.user.externalId)
          : (ctx.portal.cohortIds?.() || ['C2026-ICT', 'C2026-BUS'])
              // trainers only see cohorts they can actually create a class for
              .filter(id => r.user.role !== 'trainer' || ctx.portal.trainerAssigned(r.user.externalId, id))
              .map(id => {
              const c = ctx.portal.cohort(id);
              return { cohortId: id, course: c.course, unit: c.unit, size: c.members.length };
            }),
    }));
  },
};
