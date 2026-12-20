export default {
  id: 'privileged-access',
  order: 6.9,
  codes: {
    'LC-504': [
      'B',
      'Privileged access to recordings via controlled approval (second approver, time-limited)',
    ],
    'LC-505': ['B', 'Emergency access with mandatory justification and subsequent auditor review'],
    'LC-510': [
      'B',
      'Admins have no standing recording access; investigation access is per-session and expiring',
    ],
  },
  init(ctx) {
    const G = () => ctx.db.t('access_grants');
    ctx.breakGlass = {
      hasGrant: (uid, sid) =>
        !!G().find(
          g =>
            g.userId === uid &&
            g.sessionId === sid &&
            ['approved', 'emergency'].includes(g.status) &&
            g.expiresAt > Date.now(),
        ),
    };
    ctx.route('POST', '/api/v1/admin/access-requests', { need: 'admin', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        sessionId: 'str:1..64',
        justification: 'str:20..500',
        emergency: 'bool?',
      });
      if (!ctx.db.t('sessions').get(b.sessionId)) throw new ctx.HttpError(404, 'session_not_found');
      const g = G().insert({
        userId: r.user.id,
        sessionId: b.sessionId,
        justification: b.justification,
        status: b.emergency ? 'emergency' : 'pending',
        expiresAt: b.emergency ? Date.now() + 3600000 : null,
        reviewRequired: !!b.emergency,
        reviewed: false,
      });
      ctx.audit.append({
        type: b.emergency ? 'access.emergency_granted' : 'access.requested',
        sessionId: b.sessionId,
        actorId: r.user.id,
        actorRole: 'admin',
        targetId: g.id,
        correlationId: r.correlationId,
        payload: { justification: b.justification },
      });
      return { grant: g };
    });
    ctx.route('GET', '/api/v1/admin/access-requests', { need: 'any', roles: ['admin', 'auditor'] }, () => ({
      requests: G()
        .all()
        .map(g => ({ ...g, name: ctx.db.t('users').get(g.userId)?.name })),
    }));
    ctx.route(
      'POST',
      '/api/v1/admin/access-requests/:id/approve',
      { need: 'any', roles: ['admin', 'auditor'] },
      r => {
        const g = G().get(r.params.id);
        if (!g || g.status !== 'pending') throw new ctx.HttpError(404, 'no_pending_request');
        if (g.userId === r.user.id) throw new ctx.HttpError(403, 'cannot_approve_own_request');
        const b = ctx.validate(r.body, { minutes: 'int:5..240' });
        G().update(g.id, {
          status: 'approved',
          approvedBy: r.user.id,
          expiresAt: Date.now() + b.minutes * 60000,
        });
        ctx.audit.append({
          type: 'access.approved',
          sessionId: g.sessionId,
          actorId: r.user.id,
          actorRole: r.user.role,
          targetId: g.id,
          payload: { minutes: b.minutes },
        });
        return { ok: true };
      },
    );
    ctx.route('POST', '/api/v1/admin/access-requests/:id/review', { need: 'auditor' }, r => {
      const g = G().get(r.params.id);
      if (!g || !g.reviewRequired || g.reviewed) throw new ctx.HttpError(404, 'nothing_to_review');
      const b = ctx.validate(r.body, { outcome: 'enum:justified|unjustified', note: 'str:5..500' });
      G().update(g.id, { reviewed: true, reviewOutcome: b.outcome, reviewedBy: r.user.id });
      ctx.audit.append({
        type: 'access.emergency_reviewed',
        sessionId: g.sessionId,
        actorId: r.user.id,
        actorRole: 'auditor',
        targetId: g.id,
        payload: b,
      });
      return { ok: true };
    });
  },
};
