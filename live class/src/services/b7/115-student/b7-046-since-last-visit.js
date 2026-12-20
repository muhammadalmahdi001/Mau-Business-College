// B7-046: on opening the app a student sees only what changed since the previous sign-in: new materials, new replays, decisions on requests and classes in the next two days.
import { svc, get, kv, DAY_MS } from '../../../lib/b7.js';
export default svc({
  id: 'since-last-visit',
  code: 'B7-046',
  group: 'student7',
  order: 863,
  who: ['student', 'trainer', 'admin'],
  name: 'Since your last visit: new materials, replays, request decisions and what is next, since the previous sign-in',
  summary:
    'The previous sign-in time comes from the ledger (the sign-in before the current one; a first-time user sees the last 7 days). The reply counts new published materials and ready replays in your cohorts’ classes, attendance corrections decided, unread notifications, and lists your classes starting within 48 hours.',
  actions: [get('What changed', '/api/v1/b7/me/since-last-visit', kv('summary'), { auto: true })],
  init(ctx) {
    ctx.route('GET', '/api/v1/b7/me/since-last-visit', { need: 'any' }, r => {
      const logins = (
        ctx.b7?.ledgerByType
          ? ctx.b7.ledgerByType('auth.login', 5000)
          : ctx.audit.read().filter(e => e.type === 'auth.login')
      )
        .filter(e => e.actorId === r.user.id)
        .sort((a, b) => b.ts - a.ts);
      const since = logins[1]?.ts || Date.now() - 7 * DAY_MS;
      const vis = ctx.kit.visibleSessions(r.user);
      const ids = new Set(vis.map(s => s.id));
      const now = Date.now();
      const materials = ctx.db
        .t('materials')
        .count(
          m =>
            ids.has(m.sessionId) &&
            m.status === 'published' &&
            (m.createdAt > since || (m.versions || []).some(v => v.at > since)),
        );
      const replays = ctx.db
        .t('recordings')
        .count(
          x =>
            ids.has(x.sessionId) &&
            ['ready', 'finalized', 'complete', 'completed'].includes(x.state) &&
            (x.finalizedAt || x.createdAt) > since,
        );
      const decided = ctx.db
        .t('att_corrections')
        .count(c => c.userId === r.user.id && c.decidedAt && c.decidedAt > since);
      const unread = ctx.db.t('notifications').count(n => n.userId === r.user.id && !n.read);
      const next = vis
        .filter(
          s =>
            s.plannedStart > now &&
            s.plannedStart < now + 2 * DAY_MS &&
            !['cancelled', 'draft'].includes(s.status),
        )
        .sort((a, b) => a.plannedStart - b.plannedStart)
        .slice(0, 5)
        .map(s => ({ title: s.title, at: s.plannedStart }));
      return {
        summary: {
          previousVisit: since,
          newMaterials: materials,
          newReplays: replays,
          requestDecisions: decided,
          unreadNotifications: unread,
          nextClasses:
            next
              .map(
                x =>
                  `${x.title} @ ${new Date(x.at + 3 * 3600000).toISOString().slice(5, 16).replace('T', ' ')}`,
              )
              .join(' | ') || 'none in the next 48 hours',
        },
      };
    });
  },
});
