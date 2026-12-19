// B11-082: reconnection races: a person who dropped holds their seat while a newcomer and their own second device race to take it; 15 rounds at full capacity (LC-570).
import { drillSvc, drillLive, drillEnd, tokenFor, selfCall } from '../../../lib/b11.js';
export default drillSvc({
  id: 'reconnect-race-drill',
  code: 'B11-082',
  group: 'drill11',
  order: 4182,
  path: '/api/v1/b11/drill/reconnect-race',
  st: 'B',
  limit: 'Single process; races between several server instances are covered by the leader lock (B11-075).',
  closes: {
    'LC-570': [
      'B',
      'Reconnection races are exercised: at full capacity a dropped student’s seat survives 15 rounds of simultaneous newcomer joins, the student’s own reconnect and a second-device join; seat count never exceeds 21 and no one is double-seated',
    ],
  },
  name: 'Reconnection-race drill at full capacity',
  summary:
    'Fills a drill class to 21 people. In each of 15 rounds one student’s connection drops (seat held), then three requests fire at once: a newcomer tries to join, the student reconnects, and the student joins again from a second device. Passes only if the newcomer is always refused, the student keeps exactly one seat, and the class never holds more than 21.',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: [], title: 'DRILL reconnect race' });
    const sid = d.session.id;
    const ext = i => 'ST' + String(i).padStart(3, '0');
    try {
      const fill = await Promise.all(
        Array.from({ length: 20 }, (_, i) =>
          selfCall(ctx, tokenFor(ctx, ext(i + 1)), 'POST', `/api/v1/sessions/${sid}/join`, {
            ackRecording: true,
          }),
        ),
      );
      const ok = fill.filter(x => x.status === 200).length;
      chk('20 students seated (class full with the lead)', 20, ok, ok === 20);
      let bad = 0,
        over = 0,
        dup = 0,
        admittedNew = 0;
      const mem = () =>
        ctx.db.t('memberships').where(m => m.sessionId === sid && ctx.seats.HOLD.includes(m.state));
      for (let round = 0; round < 15; round++) {
        const victim = ctx.identity.ensure(ext(1 + (round % 20))),
          newcomer = ext(21 + (round % 5));
        ctx.bus.emit('rt.close', { sid, userId: victim.id });
        const vt = tokenFor(ctx, victim.externalId),
          nt = tokenFor(ctx, newcomer);
        const res = await Promise.all([
          selfCall(ctx, nt, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true }),
          selfCall(ctx, vt, 'POST', `/api/v1/sessions/${sid}/reconnect`, {}),
          selfCall(ctx, vt, 'POST', `/api/v1/sessions/${sid}/join`, {
            ackRecording: true,
            deviceId: 'second-device-' + round,
          }),
        ]);
        ctx.bus.emit('rt.connect', { sid, userId: victim.id });
        if (res[0].status === 200 && res[0].body?.state !== 'waiting') admittedNew++;
        const held = mem();
        if (held.length > 21) over++;
        const mine = held.filter(m => m.userId === victim.id).length;
        if (mine !== 1) dup++;
        if (res.some(x => x.status >= 500 || x.status === 0)) bad++;
      }
      chk('the newcomer was never admitted over a held seat', 0, admittedNew, admittedNew === 0);
      chk('rounds where the class held more than 21', 0, over, over === 0);
      chk('rounds where the dropped student did not hold exactly one seat', 0, dup, dup === 0);
      chk('server errors across 45 racing requests', 0, bad, bad === 0);
      const occ = ctx.seats.occupied(sid);
      chk('occupied seats at the end', 21, occ, occ === 21);
    } finally {
      drillEnd(ctx, sid);
    }
  },
});
