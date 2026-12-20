export default {
  id: 'resource-authz',
  order: 6.8,
  codes: {
    'LC-364': ['B', 'Resource-level authorization per class/session'],
    'LC-019': ['B', 'Knowing a session id grants nothing without authorization'],
    'LC-020': ['B', 'Login does not imply access to every class'],
    'LC-059': ['B', 'Enrolment verified through portal adapter'],
    'LC-060': ['B', 'Trainer assignment verified'],
    'LC-383': ['B', 'IDOR protection: every :sid route resolves authorization'],
    'LC-534': ['B', 'Portal failure denies access (fail closed)'],
    'LC-382': ['P', 'Single-tenant isolation by class; no multi-tenant model yet'],
  },
  init(ctx) {
    ctx.authz = {
      resolve(user, session, cls) {
        const deny = reason => ({ allowed: false, relation: null, reason });
        if (!cls) return deny('class_missing');
        if (user.role === 'admin') return { allowed: true, relation: 'admin' };
        const lead = session.substituteLeadId || cls.leadId;
        if (lead === user.id) return { allowed: true, relation: 'lead' };
        if (cls.leadId === user.id) return { allowed: true, relation: 'co' };
        if (cls.coIds.includes(user.id)) return { allowed: true, relation: 'co' };
        if (cls.assessorIds.includes(user.id)) return { allowed: true, relation: 'assessor' };
        if (user.role === 'auditor' || user.role === 'support')
          return deny('staff_role_has_no_class_access_without_assignment');
        const inv = ctx.db
          .t('invites')
          .find(i => i.sessionId === session.id && i.userId === user.id && i.usedAt && i.role);
        if (inv && ['observer', 'guest'].includes(inv.role)) return { allowed: true, relation: inv.role };
        if (user.role !== 'student') return deny('not_assigned_to_class');
        try {
          if (ctx.portal.isEnrolled(user.externalId, cls.cohortId))
            return { allowed: true, relation: 'student' };
          return deny('not_enrolled_in_cohort');
        } catch {
          return deny('enrolment_service_unavailable');
        }
      },
    };
  },
};
