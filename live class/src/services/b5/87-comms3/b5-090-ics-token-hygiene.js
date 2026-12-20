// B5-090: records when each calendar-feed link is actually fetched, then lists links never used or unused for a long time so they can be rotated.
import { svc, get, tbl, F } from '../../../lib/b5.js';
export default svc({
  id: 'ics-token-hygiene',
  code: 'B5-090',
  group: 'comms3',
  order: 444,
  who: ['admin'],
  name: 'Calendar-link hygiene: never-used and stale feed tokens',
  summary:
    'Watches successful feed fetches (the feed stores no last-used time) and keeps last-used and use count per person and token version. The report lists links never fetched since tracking began and links idle for N days (default 60); each is a secret URL that is better rotated than left lying around.',
  actions: [
    get(
      'Review',
      '/api/v1/b5/comms/ics-hygiene',
      tbl('rows', 'name|Person', 'role|Role', 'status|Status', 'lastAt|Last fetched|time', 'uses|Fetches'),
      { fields: [F.num('days', 'Idle days', 60)] },
    ),
  ],
  init(ctx) {
    const U = () => ctx.db.t('b5_ics_use');
    ctx.hooks.around.push(async (r, route, next) => {
      const out = await next();
      if (r.method === 'GET' && route.p === '/api/v1/b3/ics/:token') {
        try {
          const raw = String(r.params.token)
            .replace(/\.ics$/, '')
            .split('.')[0];
          const [uid, ver] = Buffer.from(raw, 'base64url').toString().split('.');
          if (uid && ver) {
            const row = U().find(x => x.userId === uid && x.ver === +ver);
            row
              ? U().update(row.id, { lastAt: Date.now(), uses: row.uses + 1 })
              : U().insert({ userId: uid, ver: +ver, lastAt: Date.now(), uses: 1 });
          }
        } catch {
          /* unparsable token: nothing to record */
        }
      }
      return out;
    });
    ctx.route('GET', '/api/v1/b5/comms/ics-hygiene', { need: 'admin' }, r => {
      const days = Math.max(1, Math.min(730, Number(r.query.days) || 60));
      const now = Date.now();
      const rows = [];
      for (const t of ctx.db.t('b3_ics').all()) {
        const u = ctx.db.t('users').get(t.userId);
        const x = U().find(y => y.userId === t.userId && y.ver === t.ver);
        const status = !x
          ? 'never fetched'
          : now - x.lastAt > days * 86400000
            ? `idle ${Math.round((now - x.lastAt) / 86400000)} days`
            : 'in use';
        if (status !== 'in use')
          rows.push({
            name: u?.name || t.userId,
            role: u?.role,
            status,
            lastAt: x?.lastAt || null,
            uses: x?.uses || 0,
          });
      }
      return { days, rows, linksTotal: ctx.db.t('b3_ics').count(), needAttention: rows.length };
    });
  },
});
