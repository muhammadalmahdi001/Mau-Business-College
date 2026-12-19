export default {
  id: 'roster',
  order: 42,
  codes: {
    'LC-071': ['B', 'Participant roster'],
    'LC-072': ['B', 'Roster shows authorized role'],
    'LC-457': ['B', 'Trainer sees current participant count'],
    'LC-083': ['B', 'Authoritative membership history'],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/roster', { need: 'member' }, r => {
      const staff = ctx.rbac.isStaff(r);
      const rows = ctx.db
        .t('memberships')
        .where(m => m.sessionId === r.session.id && ctx.seats.HOLD.includes(m.state));
      return {
        count: rows.length,
        limit: ctx.seats.limit(r.cls),
        roster: rows.map(m => {
          const u = ctx.db.t('users').get(m.userId);
          return {
            userId: m.userId,
            displayName: m.displayName,
            accountName: u.name,
            role: m.role,
            state: m.state,
            ...(staff ? { externalId: u.externalId } : {}),
          };
        }),
      };
    });
    ctx.route('GET', '/api/v1/sessions/:sid/membership-history', { need: 'access' }, r => {
      const staff = ctx.rbac.isStaff(r);
      return {
        events: ctx.db
          .t('mevents')
          .where(e => e.sessionId === r.session.id && (staff || e.userId === r.user.id))
          .sort((a, b) => a.ts - b.ts),
      };
    });
  },
};
