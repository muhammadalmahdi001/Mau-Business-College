// B9-079: seats still marked active in classes that have ended or been cancelled; one click marks them left.
import { multi, sget, act } from '../../../lib/b9.js';
const find = ctx =>
  ctx.db
    .t('memberships')
    .where(
      m =>
        m.state === 'active' &&
        ['ended', 'archived', 'cancelled'].includes(ctx.db.t('sessions').get(m.sessionId)?.status),
    );
export default multi({
  id: 'stale-memberships',
  code: 'B9-079',
  group: 'ops9',
  order: 2079,
  who: ['admin'],
  name: 'Stale memberships: active seats left behind in finished classes',
  summary:
    'A seat stays “active” if the class ended while a browser was disconnected. These rows distort seat counts, concurrent-class checks and device policy. “Mark left” sets them to left (nothing is deleted) and records one ledger event with the count.',
  actions: [
    sget(
      'Stale seats',
      '/api/v1/b9/ops/stale-memberships',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'title', label: 'Class' },
          { key: 'status', label: 'Class status' },
          { key: 'name', label: 'Person' },
          { key: 'role', label: 'Role' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['admin'] },
    ),
    act(
      'fix',
      'Mark them left',
      'POST',
      '/api/v1/b9/ops/stale-memberships/fix',
      { type: 'kv', path: 'result' },
      { who: ['admin'], confirm: 'Mark every stale seat as left?' },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b9/ops/stale-memberships', { need: 'admin' }, () => {
      const l = find(ctx);
      return {
        rows: l.slice(0, 300).map(m => {
          const s = ctx.db.t('sessions').get(m.sessionId);
          return {
            title: ctx.kit.cls(s)?.title,
            status: s.status,
            name: ctx.kit.userName(m.userId),
            role: m.role,
          };
        }),
        summary: `${l.length} stale seat(s).`,
      };
    });
    ctx.route('POST', '/api/v1/b9/ops/stale-memberships/fix', { need: 'admin' }, r => {
      const l = find(ctx);
      for (const m of l)
        ctx.db.t('memberships').update(m.id, { state: 'left', leftAt: Date.now(), leftBy: 'b9-079' });
      ctx.log.audit(r, 'b9.stale_memberships_fixed', { count: l.length });
      return { result: { fixed: l.length } };
    });
  },
});
