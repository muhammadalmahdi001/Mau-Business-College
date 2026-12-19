// B9-074: people holding an active seat in more than one live class at the same moment.
import { rpt } from '../../../lib/b9.js';
export default rpt({
  id: 'concurrent-live-memberships',
  code: 'B9-074',
  group: 'secure9',
  order: 2074,
  who: ['admin'],
  path: '/api/v1/b9/secure/concurrent-memberships',
  name: 'Concurrent live memberships: one person in two live classes at once',
  summary:
    'Reads the seat table for sessions that are live now and lists any person with active memberships in two or more of them. Staff covering two rooms can do this legitimately; a student doing it usually means a forgotten tab, or two people sharing one account.',
  cols: [
    { key: 'name', label: 'Person' },
    { key: 'role', label: 'Role' },
    { key: 'sessions', label: 'Live classes' },
    { key: 'titles', label: 'Which' },
  ],
  run(ctx) {
    const live = new Set(
      ctx.db
        .t('sessions')
        .where(s => s.status === 'live')
        .map(s => s.id),
    );
    const m = new Map();
    for (const x of ctx.db.t('memberships').where(x => live.has(x.sessionId) && x.state === 'active'))
      (m.get(x.userId) || m.set(x.userId, []).get(x.userId)).push(x.sessionId);
    const rows = [...m]
      .filter(([, l]) => l.length > 1)
      .map(([u, l]) => ({
        name: ctx.kit.userName(u),
        role: ctx.kit.user(u)?.role,
        sessions: l.length,
        titles: l.map(id => ctx.kit.cls(ctx.db.t('sessions').get(id))?.title).join(' | '),
      }));
    return { rows, summary: `${rows.length} person(s) in several live classes.` };
  },
});
