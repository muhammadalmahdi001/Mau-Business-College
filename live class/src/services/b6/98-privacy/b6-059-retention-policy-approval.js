// B6-059: a change to the retention windows needs a second administrator to approve it before it takes effect, and the approved policy is hashed into the ledger.
import { svc, act, get, kv, F, tbl, sha } from '../../../lib/b6.js';
export default svc({
  id: 'retention-policy-approval',
  code: 'B6-059',
  group: 'privacy6',
  order: 696,
  who: ['admin'],
  name: 'Retention policy approval: two-person rule for changing how long data is kept',
  closes: {
    'LC-401': [
      'B',
      'Retention and disposal windows change only through a proposal approved by a different administrator',
    ],
  },
  summary:
    'One administrator proposes new windows (days per kind). A different administrator approves or rejects. Only an approval changes B6-011’s windows; the policy hash and both names go to the ledger. A proposal expires after 7 days.',
  actions: [
    act('propose', 'Propose windows', 'POST', '/api/v1/b6/privacy/retention-proposals', kv(), {
      fields: ['recordings', 'transcripts', 'chat', 'files', 'telemetry']
        .map(k => F.num(k, k + ' (days)', undefined))
        .concat([F.text('why', 'Reason', { optional: false })]),
    }),
    get(
      'Open proposals',
      '/api/v1/b6/privacy/retention-proposals',
      tbl('rows', 'id|Id', 'by|Proposed by', 'changes|Changes', 'why|Reason', 'at|When|time'),
      { auto: true },
    ),
    act('decide', 'Approve or reject', 'POST', '/api/v1/b6/privacy/retention-proposals/:id/decide', kv(), {
      fields: [
        F.text('id', 'Proposal id', { optional: false }),
        F.sel('decision', 'Decision', ['approve', 'reject'], 'approve'),
      ],
    }),
  ],
  init(ctx) {
    const P = () => ctx.db.t('b6_retention_proposals');
    const KEYS = ['recordings', 'transcripts', 'chat', 'files', 'telemetry'];
    ctx.route('POST', '/api/v1/b6/privacy/retention-proposals', { need: 'admin', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        ...Object.fromEntries(KEYS.map(k => [k, 'int:7..3650?'])),
        why: 'str:10..300',
      });
      const changes = Object.fromEntries(KEYS.filter(k => b[k] !== undefined).map(k => [k, b[k]]));
      if (!Object.keys(changes).length) throw new ctx.HttpError(400, 'no_changes');
      const p = P().insert({ by: r.user.id, changes, why: b.why, status: 'open', at: Date.now() });
      ctx.log.audit(r, 'b6.retention.proposed', { changes }, p.id);
      return { id: p.id };
    });
    ctx.route('GET', '/api/v1/b6/privacy/retention-proposals', { need: 'admin' }, () => ({
      rows: P()
        .where(p => p.status === 'open' && Date.now() - p.at < 7 * 864e5)
        .map(p => ({
          id: p.id,
          by: ctx.kit.userName(p.by),
          changes: JSON.stringify(p.changes),
          why: p.why,
          at: p.at,
        })),
    }));
    ctx.route('POST', '/api/v1/b6/privacy/retention-proposals/:id/decide', { need: 'admin' }, r => {
      const p = P().get(r.params.id);
      if (!p || p.status !== 'open' || Date.now() - p.at > 7 * 864e5)
        throw new ctx.HttpError(404, 'no_open_proposal');
      const b = ctx.validate(r.body, { decision: 'enum:approve|reject' });
      if (p.by === r.user.id) throw new ctx.HttpError(403, 'proposer_cannot_decide');
      if (b.decision === 'reject') {
        P().update(p.id, { status: 'rejected', decidedBy: r.user.id });
        ctx.log.audit(r, 'b6.retention.rejected', {}, p.id);
        return { status: 'rejected' };
      }
      const cur = ctx.retentionKinds.windows();
      const next = ctx.kit.cfg('retention-kinds', cur).set(p.changes);
      P().update(p.id, { status: 'approved', decidedBy: r.user.id, decidedAt: Date.now() });
      ctx.log.audit(
        r,
        'b6.retention.approved',
        { proposedBy: p.by, policySha256: sha(JSON.stringify(next)), windows: next },
        p.id,
      );
      return { status: 'approved', windows: next };
    });
  },
});
