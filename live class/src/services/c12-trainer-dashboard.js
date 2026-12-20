export default {
  id: 'trainer-dashboard',
  order: 63,
  codes: {
    'LC-451': ['B', 'Trainer upcoming teaching sessions'],
    'LC-452': ['B', 'Trainer past sessions'],
    'LC-458': ['P', 'Available controls listed per session state', 'Static mapping'],
  },
  init(ctx) {
    ctx.route('GET', '/api/v1/dashboard/trainer', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const all = ctx.views.forUser(r.user);
      const now = Date.now();
      const withCounts = s => ({
        ...s,
        occupied: ctx.seats.occupied(s.id),
        waiting: ctx.db.t('memberships').count(m => m.sessionId === s.id && m.state === 'waiting'),
      });
      return {
        upcoming: all
          .filter(s => s.plannedEnd > now && !['cancelled', 'archived', 'ended'].includes(s.status))
          .map(withCounts),
        past: all
          .filter(s => s.status === 'ended')
          .reverse()
          .slice(0, 50),
        incidents: ctx.db
          .t('incidents')
          .count(i => i.status === 'open' && ctx.views.forUser(r.user).some(s => s.id === i.sessionId)),
        controls: [
          'start',
          'pause',
          'resume',
          'end',
          'mute',
          'admit',
          'remove',
          'chat-control',
          'polls',
          'whiteboard',
          'recording',
        ],
      };
    });
  },
};
