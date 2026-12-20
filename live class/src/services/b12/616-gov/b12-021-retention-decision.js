// B12-021 (LC-492): the audit retention period as a governed decision. The ledger floor (B6-060) was a number anyone with admin rights could lower. Now the period is proposed with its legal citation and reasons, approved by a second administrator, and the floor cannot be lowered except through a newly approved decision; raising it is allowed at once. The decision is reviewed yearly.
import { multi, sget, act } from '../../../lib/b12.js';
export default multi({
  id: 'retention-decision',
  code: 'B12-021',
  group: 'gov12',
  order: 6021,
  who: ['admin', 'auditor'],
  st: 'B',
  closes: {
    'LC-492': [
      'B',
      'Audit retention period is a recorded, second-person-approved decision with a legal citation, reviewed yearly; the ledger floor cannot be lowered outside an approved decision (raising is immediate). Choosing the legal period is the college’s decision',
    ],
  },
  name: 'Audit retention: proposed, approved, enforced',
  limit: 'The system records and enforces the college’s decision; it does not decide the legal period.',
  summary:
    'Propose how long audit records are kept, with the law or policy it rests on and why. A different administrator approves it, and from then on the ledger retention floor cannot go below it. A longer period can be set immediately; a shorter one needs a new proposal and approval. The decision is due for review every year.',
  actions: [
    sget(
      'Retention decision',
      '/api/v1/b12/retention',
      { type: 'kv', path: 'result' },
      { who: ['admin', 'auditor'], auto: true },
    ),
    act(
      'propose',
      'Propose a period',
      'POST',
      '/api/v1/b12/retention/propose',
      { type: 'kv' },
      {
        who: ['admin'],
        fields: [
          { name: 'days', type: 'number', label: 'Days to keep (365 or more)' },
          { name: 'citation', type: 'text', label: 'Law or policy relied on' },
          { name: 'reason', type: 'text', label: 'Why this period' },
        ],
      },
    ),
    act(
      'approve',
      'Approve (different administrator)',
      'POST',
      '/api/v1/b12/retention/:id/approve',
      { type: 'kv' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const P = () => ctx.db.t('b12_retention_decisions');
    const floor = ctx.kit.cfg('ledger-retention', { floorDays: 2555 });
    const YEAR = 365 * 86400000;
    const active = () =>
      P()
        .where(x => x.status === 'approved')
        .sort((a, b) => b.approvedAt - a.approvedAt)[0];
    ctx.hooks.around.push(async (r, route, next) => {
      if (r.method === 'PUT' && r.path === '/api/v1/b6/admin/ledger-retention') {
        const a = active();
        const want = Number(r.body?.floorDays);
        if (a && Number.isFinite(want) && want < a.days)
          throw new ctx.HttpError(409, 'below_approved_retention', {
            approvedDays: a.days,
            hint: 'propose and approve a new retention decision first',
          });
      }
      return next();
    });
    ctx.route('GET', '/api/v1/b12/retention', { need: 'any', roles: ['admin', 'auditor'] }, () => {
      const a = active();
      const open = P().find(x => x.status === 'proposed');
      return {
        result: {
          floorDays: floor.get().floorDays,
          decision: a
            ? {
                id: a.id,
                days: a.days,
                citation: a.citation,
                reason: a.reason,
                approvedAt: a.approvedAt,
                reviewDue: a.approvedAt + YEAR,
                reviewOverdue: a.approvedAt + YEAR < Date.now(),
              }
            : null,
          proposal: open
            ? { id: open.id, days: open.days, citation: open.citation, proposedBy: open.proposedBy }
            : null,
          enforced: !!a && floor.get().floorDays >= a.days,
        },
      };
    });
    ctx.route('POST', '/api/v1/b12/retention/propose', { need: 'admin', status: 201 }, r => {
      const b = ctx.validate(r.body, {
        days: 'int:365..36500',
        citation: 'str:5..300',
        reason: 'str:20..1000',
      });
      if (P().find(x => x.status === 'proposed')) throw new ctx.HttpError(409, 'proposal_already_open');
      const p = P().insert({ ...b, status: 'proposed', proposedBy: r.user.id });
      ctx.log.audit(r, 'retention.proposed', { days: b.days, citation: b.citation }, p.id);
      return { proposal: p };
    });
    ctx.route('POST', '/api/v1/b12/retention/:id/approve', { need: 'admin' }, r => {
      const p = P().get(r.params.id);
      if (!p || p.status !== 'proposed') throw new ctx.HttpError(404, 'no_proposal');
      if (p.proposedBy === r.user.id) throw new ctx.HttpError(403, 'second_administrator_required');
      P()
        .where(x => x.status === 'approved')
        .forEach(x => P().update(x.id, { status: 'superseded' }));
      const x = P().update(p.id, { status: 'approved', approvedBy: r.user.id, approvedAt: Date.now() });
      floor.set({ floorDays: p.days });
      ctx.log.audit(r, 'retention.approved', { days: p.days, citation: p.citation }, p.id);
      return { decision: x, floorDays: p.days };
    });
    ctx.kit.every(
      'b12-retention-review',
      24 * 3600000,
      () => {
        const a = active();
        if (a && a.approvedAt + YEAR < Date.now())
          ctx.kit.alert({
            kind: 'retention.review_due',
            severity: 'warning',
            audience: 'admins',
            key: 'b12-retention-review',
            ttlMs: 30 * 86400000,
            text: 'The audit retention decision is more than a year old and needs review.',
          });
      },
      { name: 'Retention decision review' },
    );
  },
});
