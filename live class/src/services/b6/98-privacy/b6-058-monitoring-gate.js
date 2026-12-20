// B6-058: intrusive monitoring (focus-loss tracking) is refused until an administrator records an approved assessment reference; approval can be withdrawn.
import { svc, act, get, kv, F } from '../../../lib/b6.js';
export default svc({
  id: 'monitoring-gate',
  code: 'B6-058',
  group: 'privacy6',
  order: 695,
  who: ['admin'],
  name: 'Monitoring gate: attention tracking blocked until an assessment is approved',
  closes: {
    'LC-407': ['B', 'Intrusive monitoring cannot run without a recorded, approved governance assessment'],
  },
  summary:
    'The focus-loss reporting route answers 403 “monitoring_not_approved” until an administrator records an assessment reference and approver. The record has an expiry; after it the gate closes again. Every approval and withdrawal is in the ledger.',
  actions: [
    get('Gate state', '/api/v1/b6/privacy/monitoring-gate', kv(), { auto: true }),
    act('approve', 'Record approval', 'PUT', '/api/v1/b6/privacy/monitoring-gate', kv(), {
      fields: [
        F.text('reference', 'Assessment reference', { optional: false }),
        F.text('approvedBy', 'Approved by (name and role)', { optional: false }),
        F.num('validDays', 'Valid for (days)', 180),
      ],
    }),
    act('withdraw', 'Withdraw approval', 'DELETE', '/api/v1/b6/privacy/monitoring-gate', kv(), {
      confirm: 'Withdraw monitoring approval?',
    }),
  ],
  init(ctx) {
    const K = ctx.db.t('kv');
    const key = 'b6:monitoring';
    const get_ = () => K.get(key)?.v || null;
    const open = () => {
      const g = get_();
      return !!g && !g.withdrawn && g.until > Date.now();
    };
    ctx.hooks.around.push(async (r, rt, next) => {
      if (r.method === 'POST' && /\/(focus|attention)/.test(r.path) && !/\/b6\//.test(r.path) && !open())
        throw new ctx.HttpError(403, 'monitoring_not_approved');
      return next();
    });
    ctx.route('GET', '/api/v1/b6/privacy/monitoring-gate', { need: 'admin' }, () => ({
      open: open(),
      approval: get_(),
    }));
    ctx.route('PUT', '/api/v1/b6/privacy/monitoring-gate', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, {
        reference: 'str:3..80',
        approvedBy: 'str:3..100',
        validDays: 'int:1..730?',
      });
      const v = {
        ...b,
        at: Date.now(),
        until: Date.now() + (b.validDays || 180) * 864e5,
        withdrawn: false,
        by: r.user.id,
      };
      K.get(key) ? K.update(key, { v }) : K.insert({ id: key, v });
      ctx.log.audit(r, 'b6.monitoring.approved', {
        reference: b.reference,
        approvedBy: b.approvedBy,
        until: v.until,
      });
      return { open: true, approval: v };
    });
    ctx.route('DELETE', '/api/v1/b6/privacy/monitoring-gate', { need: 'admin' }, r => {
      const g = get_();
      if (g) K.update(key, { v: { ...g, withdrawn: true } });
      ctx.log.audit(r, 'b6.monitoring.withdrawn', {});
      return { open: false };
    });
  },
});
