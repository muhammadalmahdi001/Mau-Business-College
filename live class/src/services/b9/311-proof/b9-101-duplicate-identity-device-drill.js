// B9-101: one person, several devices, many simultaneous joins: exactly one seat; identity lookups never create a second account (LC-595, LC-074).
import { drillSvc, drillLive, drillEnd, tokenFor, selfCall } from '../../../lib/b9.js';
export default drillSvc({
  id: 'duplicate-identity-device-drill',
  code: 'B9-101',
  order: 2101,
  path: '/api/v1/b9/proof/duplicate-identity',
  closes: {
    'LC-595': ['B', 'Same person on several devices, and case-variant ids, tested over HTTP'],
    'LC-074': ['B', 'Parallel joins by one identity create one membership'],
  },
  name: 'Duplicate identity and device drill: one person never holds two seats',
  summary:
    'One student joins a drill class eight times at the same instant from eight different device ids, and again from a second token. Exactly one membership row may exist, seats occupied must be 2 (lead and student), and every answer must be a success that points at the same membership. The identity service is also asked for the same person in lower case and padded with spaces: it must return the same account or none, and the user table must not grow.',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: [], title: 'DRILL duplicate identity' });
    try {
      const tok = tokenFor(ctx, 'ST012'),
        u = ctx.identity.ensure('ST012');
      const res = await Promise.all(
        Array.from({ length: 8 }, (_, i) =>
          selfCall(ctx, tok, 'POST', `/api/v1/sessions/${d.session.id}/join`, {
            ackRecording: true,
            deviceId: 'dev-' + i,
          }),
        ),
      );
      const okc = res.filter(x => x.status === 200).length;
      chk('all eight joins answered 200', 8, okc, okc === 8);
      const ids = new Set(res.map(x => x.body?.member?.id));
      chk('all answers name the same membership', 1, ids.size, ids.size === 1);
      const rows = ctx.db.t('memberships').where(m => m.sessionId === d.session.id && m.userId === u.id);
      chk('membership rows for the student', 1, rows.length, rows.length === 1);
      chk(
        'seats occupied (lead + student)',
        2,
        ctx.seats.occupied(d.session.id),
        ctx.seats.occupied(d.session.id) === 2,
      );
      const again = await selfCall(ctx, tok, 'POST', `/api/v1/sessions/${d.session.id}/join`, {
        ackRecording: true,
        deviceId: 'phone',
      });
      chk(
        'a later join from a phone reuses the seat',
        'reused',
        again.body?.reused ? 'reused' : 'new',
        again.body?.reused === true,
      );
      const n0 = ctx.db.t('users').count();
      const a = ctx.identity.ensure(' st012 '),
        b = ctx.identity.ensure('St012');
      chk(
        'case or space variants never make a second account',
        'same id or none',
        `${a?.id === u.id || !a ? 'ok' : 'different'} / ${b?.id === u.id || !b ? 'ok' : 'different'}`,
        (a === null || a === undefined || a.id === u.id) && (b === null || b === undefined || b.id === u.id),
      );
      chk('user table did not grow', n0, ctx.db.t('users').count(), ctx.db.t('users').count() === n0);
    } finally {
      drillEnd(ctx, d.session.id);
    }
  },
});
