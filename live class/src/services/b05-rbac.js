export default {
  id: 'rbac',
  order: 7,
  codes: {
    'LC-363': ['B', 'Server-side RBAC on every route'],
    'LC-365': [
      'B',
      'Least-privilege default (need defaults to authenticated-only; session routes need access)',
    ],
    'LC-366': ['B', 'Student/trainer/co-trainer/assessor/support/auditor/admin separation'],
    'LC-073': ['B', 'Role never read from request body; derived server-side'],
    'LC-303': ['B', 'Audit administration (auditor) separate from class administration (admin)'],
    'LC-290': ['B', 'Failed authorization recorded in ledger'],
  },
  init(ctx) {
    const rel = r => r.access?.relation;
    const deny = (r, need, why) => {
      ctx.audit.append({
        type: 'authz.denied',
        sessionId: r.session?.id,
        actorId: r.user?.id,
        actorRole: r.user?.role,
        correlationId: r.correlationId,
        payload: { need, path: r.path, why },
      });
      ctx.bus.emit('authz.denied', { user: r.user?.id, path: r.path });
      throw new ctx.HttpError(403, 'forbidden', { reason: why || need });
    };
    ctx.rbac = {
      require(r, need, roles) {
        if (roles && !roles.includes(r.user.role)) deny(r, 'role', 'role_not_permitted');
        switch (need) {
          case 'any':
            return;
          case 'admin':
            if (r.user.role !== 'admin') deny(r, need, 'admin_only');
            return;
          case 'auditor':
            if (r.user.role !== 'auditor') deny(r, need, 'auditor_only');
            return;
          case 'access':
            if (!r.access?.allowed) deny(r, need, r.access?.reason);
            return;
          case 'staff':
            if (!['lead', 'co', 'admin'].includes(rel(r))) deny(r, need, 'staff_only');
            return;
          case 'lead':
            if (!['lead', 'admin'].includes(rel(r))) deny(r, need, 'lead_trainer_only');
            return;
          case 'teaching':
            if (!['lead', 'co', 'assessor', 'admin'].includes(rel(r))) deny(r, need, 'teaching_staff_only');
            return;
          case 'member':
            if (!r.member) deny(r, need, 'not_an_active_member');
            return;
          case 'trainer':
            if (!['trainer', 'admin'].includes(r.user.role)) deny(r, need, 'trainer_only');
            return;
          default:
            deny(r, need, 'unknown_policy');
        }
      },
      isStaff: r => ['lead', 'co', 'admin'].includes(rel(r)),
    };
  },
};
