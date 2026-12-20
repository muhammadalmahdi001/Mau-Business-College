export default {
  id: 'access-explainer',
  order: 60,
  codes: { 'LC-487': ['B', 'Clear, human-readable explanation when access is denied'] },
  init(ctx) {
    const text = {
      not_enrolled_in_cohort: 'You are not enrolled in the cohort for this class.',
      not_assigned_to_class: 'You are not assigned to teach this class.',
      enrolment_service_unavailable:
        'We could not verify your enrolment right now. Access is withheld until it can be verified.',
      staff_role_has_no_class_access_without_assignment: 'Your role does not grant access to class content.',
      class_missing: 'This class no longer exists.',
    };
    ctx.route('GET', '/api/v1/sessions/:sid/access', r => ({
      allowed: r.access.allowed,
      relation: r.access.relation,
      reason: r.access.reason || null,
      explanation: r.access.allowed
        ? 'You may join this class.'
        : text[r.access.reason] || 'You do not have access to this class.',
    }));
  },
};
