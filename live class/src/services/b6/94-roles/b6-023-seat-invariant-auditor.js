// B6-023: autonomous: every minute, checks every live class for more than 21 seats in use, one person in two seats, and seats held by deactivated accounts.
import { autoSvc } from '../../../lib/b6.js';
const scan = ctx => {
  const out = [];
  for (const s of ctx.db.t('sessions').where(x => ['live', 'scheduled'].includes(x.status))) {
    const act = ctx.db.t('memberships').where(m => m.sessionId === s.id && m.state === 'active');
    if (act.length > ctx.cfg.hardLimit)
      out.push({ sessionId: s.id, kind: 'over_limit', detail: `${act.length} active seats` });
    const by = new Map();
    for (const m of act) by.set(m.userId, (by.get(m.userId) || 0) + 1);
    for (const [u, n] of by)
      if (n > 1)
        out.push({
          sessionId: s.id,
          kind: 'duplicate_seat',
          detail: `${ctx.kit.userName(u)} holds ${n} seats`,
        });
    for (const m of act) {
      const u = ctx.db.t('users').get(m.userId);
      if (!u || !u.active)
        out.push({ sessionId: s.id, kind: 'inactive_account_seated', detail: String(m.userId) });
    }
  }
  return out;
};
export default autoSvc({
  id: 'seat-invariant-auditor',
  code: 'B6-023',
  group: 'roles6',
  order: 631,
  st: 'P',
  name: 'Seat invariant auditor: over-limit, duplicate and inactive seats found within a minute',
  closes: {
    'LC-005': ['P', 'Seat invariants re-checked every minute'],
    'LC-087': ['P', 'Stale or duplicate seats detected every minute'],
  },
  limit:
    'Detects a broken seat count after the fact; it does not make admission safe across two server processes. That needs a shared database with row locks, which this JSON store does not have.',
  summary:
    'Reads memberships of live and scheduled classes and raises a critical alert for any seat count above the hard limit, a person seated twice, or a deactivated account holding a seat.',
  def: {},
  everyMs: 60000,
  rows: 'rows',
  cols: [
    { key: 'sessionId', label: 'Class' },
    { key: 'kind', label: 'Problem' },
    { key: 'detail', label: 'Detail' },
  ],
  run(ctx) {
    const f = scan(ctx);
    for (const x of f)
      ctx.kit.alert({
        kind: 'seat.' + x.kind,
        severity: 'critical',
        sessionId: x.sessionId,
        text: `${x.kind}: ${x.detail}`,
        alsoAdmins: true,
        key: `b6:seat:${x.sessionId}:${x.kind}`,
        ttlMs: 600000,
      });
    return { problems: f.length };
  },
  extra: ctx => ({ rows: scan(ctx) }),
});
