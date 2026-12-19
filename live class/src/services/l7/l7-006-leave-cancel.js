// L7-006: take a leave booking back. A trainer who booked leave and no longer needs it can cancel it; the classes it had
// marked for cover stop being proposed for substitution. Admins can cancel anyone's. Cancelling twice does nothing.
import { b7t } from '../../lib/b7.js';
export default {
  id: 'l7-leave-cancel',
  order: 7306,
  group: 'l7',
  codes: {
    'L7-006': [
      'B',
      'Cancel a trainer leave booking, so classes marked for cover are no longer proposed for substitution',
    ],
  },
  init(ctx) {
    ctx.route('DELETE', '/api/v1/b7/trainer/leave/:id', { need: 'any', roles: ['trainer', 'admin'] }, r => {
      const T = b7t(ctx)('leaves');
      const l = T.get(r.params.id);
      if (!l || (l.userId !== r.user.id && r.user.role !== 'admin'))
        throw new ctx.HttpError(404, 'leave_not_found');
      if (l.cancelled) return { ok: true, already: true };
      if (l.to < Date.now() - 86400000) throw new ctx.HttpError(409, 'leave_already_over');
      T.update(l.id, { cancelled: true, cancelledAt: Date.now(), cancelledBy: r.user.id });
      ctx.log.audit(r, 'l7.leave.cancelled', { from: l.from, to: l.to }, l.id);
      return { ok: true };
    });
  },
};
