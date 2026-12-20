// B9-104: a student moves from laptop to phone mid-class: the seat follows, nobody is locked out, the old device is no longer a second seat (LC-573).
import { drillSvc, drillLive, drillEnd, tokenFor, selfCall } from '../../../lib/b9.js';
export default drillSvc({
  id: 'device-change-drill',
  code: 'B9-104',
  order: 2104,
  path: '/api/v1/b9/proof/device-change',
  closes: {
    'LC-573': [
      'P',
      'Seat handover tested through the join API with device ids; real browsers on two devices are not driven',
    ],
  },
  name: 'Device-change drill: laptop to phone without losing the seat',
  summary:
    'A student joins with a laptop id, then with a phone id (a new token each time, as after a fresh sign-in). The second join must succeed, reuse the seat, and the class must still show exactly one seat for this person. A third join from a third device must also be accepted, and leaving from the last device must free the seat so that seats occupied returns to 1 (the lead).',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: [], title: 'DRILL device change' });
    try {
      const sid = d.session.id,
        J = (id, dev) =>
          selfCall(ctx, tokenFor(ctx, 'ST014'), 'POST', `/api/v1/sessions/${sid}/join`, {
            ackRecording: true,
            deviceId: dev,
          });
      const a = await J('', 'laptop');
      const b = await J('', 'phone');
      const c = await J('', 'tablet');
      chk('laptop join', 200, a.status, a.status === 200);
      chk('phone join accepted', 200, b.status, b.status === 200);
      chk(
        'phone join reused the seat',
        'reused',
        b.body?.reused ? 'reused' : 'new seat',
        b.body?.reused === true,
      );
      chk('tablet join accepted', 200, c.status, c.status === 200);
      chk('seats occupied with three devices', 2, ctx.seats.occupied(sid), ctx.seats.occupied(sid) === 2);
      const lv = await selfCall(ctx, tokenFor(ctx, 'ST014'), 'POST', `/api/v1/sessions/${sid}/leave`, {});
      chk('leave answered 200', 200, lv.status, lv.status === 200);
      chk('seat freed after leaving', 1, ctx.seats.occupied(sid), ctx.seats.occupied(sid) === 1);
      const back = await J('', 'phone');
      chk('student can come back after leaving', 200, back.status, back.status === 200);
    } finally {
      drillEnd(ctx, d.session.id);
    }
  },
});
