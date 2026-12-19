// B8-066: e-mail bounces suppress the address (hard bounce at once, soft after three in a week); suppressed addresses are no longer queued.
import { multi, sget, act, b8t } from '../../../lib/b8.js';
export default multi({
  id: 'bounce-handler',
  code: 'B8-066',
  group: 'comms8',
  order: 1410,
  who: ['admin'],
  name: 'Bounce handler: stop sending e-mail to addresses that bounce',
  summary:
    'Admins (or the mail relay) report a bounce for an address: a hard bounce suppresses it immediately, three soft bounces within 7 days suppress it. Once suppressed, new e-mail jobs for that address are not queued and the notification’s e-mail status becomes “suppressed”; in-portal delivery continues. Admin can lift a suppression.',
  actions: [
    sget(
      'Suppressed addresses',
      '/api/v1/b8/comms/bounces',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'address', label: 'Address' },
          { key: 'reason', label: 'Reason' },
          { key: 'at', label: 'Since', fmt: 'time' },
        ],
      },
      { auto: true, who: ['admin'] },
    ),
    act(
      'report',
      'Report a bounce',
      'POST',
      '/api/v1/b8/comms/bounces',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        fields: [
          { name: 'address', label: 'Address / portal id', type: 'text' },
          { name: 'kind', label: 'Kind', type: 'select', options: ['hard', 'soft'], default: 'hard' },
          { name: 'reason', label: 'Reason', type: 'text', optional: true },
        ],
      },
    ),
    act(
      'lift',
      'Lift suppression',
      'POST',
      '/api/v1/b8/comms/bounces/lift',
      { type: 'kv', path: 'result' },
      { who: ['admin'], fields: [{ name: 'address', label: 'Address', type: 'text' }] },
    ),
  ],
  routes(ctx) {
    const S = b8t(ctx)('suppressed'),
      Bn = b8t(ctx)('bounces');
    const norm = a =>
      String(a || '')
        .trim()
        .toLowerCase();
    ctx.b8 = ctx.b8 || {};
    ctx.b8.suppressed = a => !!S.find(x => x.address === norm(a) && !x.lifted);
    const orig = ctx.jobs.enqueue;
    ctx.jobs.enqueue = (name, payload, o = {}) => {
      if (name === 'email' && payload?.to && ctx.b8.suppressed(payload.to)) {
        if (payload.notificationId)
          ctx.db.t('notifications').update(payload.notificationId, { emailStatus: 'suppressed' });
        return { id: null, suppressed: true, digested: true };
      }
      return orig(name, payload, o);
    };
    ctx.route('GET', '/api/v1/b8/comms/bounces', { need: 'admin' }, () => ({
      rows: S.where(x => !x.lifted).map(x => ({ address: x.address, reason: x.reason, at: x.createdAt })),
    }));
    ctx.route('POST', '/api/v1/b8/comms/bounces', { need: 'admin' }, r => {
      const a = norm(r.body?.address),
        kind = r.body?.kind;
      if (!a || a.length > 200 || !['hard', 'soft'].includes(kind))
        throw new ctx.HttpError(400, 'address_and_kind_required');
      Bn.insert({ address: a, kind, reason: String(r.body.reason || '').slice(0, 200) });
      const soft = Bn.count(
        x => x.address === a && x.kind === 'soft' && x.createdAt > Date.now() - 7 * 86400000,
      );
      const sup = ctx.b8.suppressed(a);
      let now = false;
      if (!sup && (kind === 'hard' || soft >= 3)) {
        S.insert({ address: a, reason: kind === 'hard' ? 'hard bounce' : '3 soft bounces in 7 days' });
        now = true;
        ctx.log.audit(r, 'b8.email_suppressed', { address: a, kind });
      }
      return { result: { address: a, softInWeek: soft, suppressed: sup || now } };
    });
    ctx.route('POST', '/api/v1/b8/comms/bounces/lift', { need: 'admin' }, r => {
      const x = S.find(y => y.address === norm(r.body?.address) && !y.lifted);
      if (!x) throw new ctx.HttpError(404, 'not_suppressed');
      S.update(x.id, { lifted: true });
      Bn.where(b => b.address === x.address).forEach(b => Bn.remove(b.id));
      ctx.log.audit(r, 'b8.email_unsuppressed', { address: x.address });
      return { result: { lifted: x.address } };
    });
  },
});
