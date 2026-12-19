// B8-097: one account being refused on many different class sessions in a short time: a sign of ID guessing.
import { rpt, clamp } from '../../../lib/b8.js';
export default rpt({
  id: 'cross-session-probe-detector',
  code: 'B8-097',
  group: 'secure8',
  order: 1613,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/secure/session-probing',
  name: 'Cross-session probe detector: accounts trying many session IDs they cannot open',
  summary:
    'The ledger’s authorization refusals (authz.denied) are grouped by account and session id. An account refused on at least 5 different sessions within 15 minutes (adjustable) is listed. Ordinary mistakes touch one or two sessions; walking through IDs touches many.',
  fields: [
    { name: 'distinct', label: 'Different sessions refused', type: 'number', default: 5, optional: true },
  ],
  cols: [
    { key: 'user', label: 'Account' },
    { key: 'role', label: 'Role' },
    { key: 'sessions', label: 'Different sessions' },
    { key: 'last', label: 'Last refusal', fmt: 'time' },
  ],
  run(ctx, r) {
    const need = clamp(r.query.distinct, 5, 2, 100),
      now = Date.now();
    const by = new Map();
    for (const p of ctx.audit
      .read()
      .filter(e => e.type === 'authz.denied' && e.sessionId && e.actorId && now - e.ts <= 24 * 3600000))
      (by.get(p.actorId) || by.set(p.actorId, []).get(p.actorId)).push({ sid: p.sessionId, ts: p.ts });
    const rows = [];
    for (const [u, list] of by) {
      let best = 0,
        last = 0;
      for (let i = 0; i < list.length; i++) {
        const w = new Set();
        for (let j = i; j < list.length && list[j].ts - list[i].ts <= 900000; j++) w.add(list[j].sid);
        if (w.size > best) {
          best = w.size;
          last = list[Math.min(list.length - 1, i + w.size - 1)].ts;
        }
      }
      if (best >= need)
        rows.push({ user: ctx.kit.userName(u), role: ctx.kit.user(u)?.role || '', sessions: best, last });
    }
    rows.sort((a, b) => b.sessions - a.sessions);
    return { rows, summary: `${rows.length} account(s) probing.` };
  },
});
