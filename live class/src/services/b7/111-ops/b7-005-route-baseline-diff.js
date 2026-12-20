// B7-005: remembers the route table of an approved release; reports routes added, removed or loosened (public, lower role) since then and alerts on the risky ones.
import { svc, get, act, tbl, kv, b7t } from '../../../lib/b7.js';
const RANK = { public: 0, any: 1, access: 2, member: 3, staff: 4, lead: 5, trainer: 5, auditor: 6, admin: 7 };
const sig = rt => ({
  key: rt.method + ' ' + rt.p,
  need: rt.opts.public ? 'public' : rt.opts.need || 'any',
  roles: rt.opts.roles ? [...rt.opts.roles].sort().join('|') : '',
});
export default svc({
  id: 'route-baseline-diff',
  code: 'B7-005',
  closes: { 'LC-512': ['P', 'Change detection on the API surface against an approved baseline'] },
  group: 'ops7',
  order: 804,
  who: ['admin'],
  name: 'Route baseline diff: API surface compared with the approved release, loosened access flagged',
  summary:
    'An administrator approves the current route table as the baseline. Every 6 hours (and on demand) the live table is compared: new routes, removed routes and routes whose required role went down or became public. Removed or loosened routes raise one alert.',
  actions: [
    get(
      'Diff against baseline',
      '/api/v1/b7/ops/route-diff',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'change', label: 'Change' },
          { key: 'route', label: 'Route' },
          { key: 'detail', label: 'Detail' },
        ],
        note: 'summary',
      },
      { auto: true },
    ),
    act('accept', 'Approve current routes as baseline', 'POST', '/api/v1/b7/ops/route-baseline', kv(), {
      who: ['admin'],
      confirm: 'Replace the baseline with the current route table?',
    }),
  ],
  init(ctx) {
    const KV = () => ctx.db.t('kv');
    const K = 'b7:route-baseline';
    const live = () => Object.fromEntries(ctx.routeTable.map(rt => [sig(rt).key, sig(rt)]));
    const diff = () => {
      const base = KV().get(K)?.v;
      if (!base) return { baseline: false, rows: [], summary: 'No baseline approved yet.' };
      const cur = live();
      const rows = [];
      for (const [k, s] of Object.entries(cur)) {
        if (!base.routes[k]) rows.push({ change: 'added', route: k, detail: 'requires ' + s.need });
        else {
          const b = base.routes[k];
          if ((RANK[s.need] ?? 1) < (RANK[b.need] ?? 1))
            rows.push({ change: 'loosened', route: k, detail: `${b.need} → ${s.need}` });
          else if (s.need !== b.need || s.roles !== b.roles)
            rows.push({
              change: 'changed',
              route: k,
              detail: `${b.need}${b.roles ? ' [' + b.roles + ']' : ''} → ${s.need}${s.roles ? ' [' + s.roles + ']' : ''}`,
            });
        }
      }
      for (const k of Object.keys(base.routes))
        if (!cur[k]) rows.push({ change: 'removed', route: k, detail: '' });
      return {
        baseline: true,
        approvedAt: base.at,
        rows,
        summary: `${rows.filter(x => x.change === 'added').length} added, ${rows.filter(x => x.change === 'removed').length} removed, ${rows.filter(x => x.change === 'loosened').length} loosened, ${rows.filter(x => x.change === 'changed').length} changed`,
      };
    };
    ctx.b7 = ctx.b7 || {};
    ctx.b7.routeDiff = diff;
    ctx.kit.every(
      'route-baseline-diff',
      6 * 3600000,
      () => {
        const d = diff();
        const risky = d.rows.filter(x => x.change === 'removed' || x.change === 'loosened');
        if (risky.length)
          ctx.kit.alert({
            kind: 'ops.api_surface_changed',
            severity: risky.some(x => x.change === 'loosened') ? 'critical' : 'warning',
            key:
              'route-diff:' +
              risky
                .map(x => x.route)
                .sort()
                .join(',').length,
            text:
              risky.length +
              ' route(s) removed or loosened since the approved baseline: ' +
              risky
                .slice(0, 3)
                .map(x => x.route)
                .join('; '),
            audience: 'admins',
            ttlMs: 86400000,
          });
        return { rows: d.rows.length, risky: risky.length };
      },
      { title: 'Route baseline diff' },
    );
    ctx.route('GET', '/api/v1/b7/ops/route-diff', { need: 'admin' }, () => diff());
    ctx.route('POST', '/api/v1/b7/ops/route-baseline', { need: 'admin' }, r => {
      const v = { at: Date.now(), by: r.user.id, routes: live() };
      KV().get(K) ? KV().update(K, { v }) : KV().insert({ id: K, v });
      ctx.log.audit(r, 'b7.route_baseline.approved', { routes: Object.keys(v.routes).length });
      return { approvedAt: v.at, routes: Object.keys(v.routes).length };
    });
  },
});
