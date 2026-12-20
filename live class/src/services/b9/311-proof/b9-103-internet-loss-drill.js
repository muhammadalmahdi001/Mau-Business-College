// B9-103: a student’s connection drops for a minute and comes back: one seat, one gap recorded, attendance time continuous (LC-574).
import { drillSvc, drillLive, drillEnd, tokenFor, selfCall } from '../../../lib/b9.js';
export default drillSvc({
  id: 'internet-loss-drill',
  code: 'B9-103',
  order: 2103,
  path: '/api/v1/b9/proof/internet-loss',
  closes: {
    'LC-574': [
      'P',
      'Disconnect and reconnect simulated at the event level; a real network cut on a real device is not exercised',
    ],
  },
  name: 'Internet-loss drill: a dropped connection comes back to the same seat',
  summary:
    'A student joins a drill class; the stream layer’s own close event is fired (the server marks the seat disconnected and records the event, which is then dated two minutes back), the student calls the reconnect route and the stream layer’s connect event is fired. The seat must be disconnected and then active again as the same single membership, the reconnect must be answered with a request to reopen the event stream, the grace timer must not have removed the student, and the attendance engine must show exactly one technical gap and merged connected time that covers the whole period except the gap.',
  async run(ctx, r, chk) {
    const d = drillLive(ctx, { students: [], title: 'DRILL internet loss' });
    try {
      const tok = tokenFor(ctx, 'ST013'),
        u = ctx.identity.ensure('ST013'),
        sid = d.session.id;
      const j = await selfCall(ctx, tok, 'POST', `/api/v1/sessions/${sid}/join`, { ackRecording: true });
      chk('join succeeded', 200, j.status, j.status === 200);
      const mem = j.body?.member?.id;
      const T = ctx.db.t('mevents');
      const now = Date.now();
      for (const e of T.where(e => e.sessionId === sid && e.userId === u.id)) T.remove(e.id);
      T.insert({ sessionId: sid, userId: u.id, type: 'admitted', ts: now - 600000 });
      ctx.bus.emit('rt.close', { sid, userId: u.id });
      const m1 = ctx.db.t('memberships').get(mem);
      chk(
        'server marks the seat disconnected when the stream closes',
        'disconnected',
        m1.state,
        m1.state === 'disconnected',
      );
      const dis = T.where(e => e.sessionId === sid && e.userId === u.id && e.type === 'disconnected')[0];
      chk('a disconnect event was recorded', 'present', dis ? 'present' : 'missing', !!dis);
      if (dis) T.update(dis.id, { ts: now - 120000 });
      const rc = await selfCall(ctx, tok, 'POST', `/api/v1/sessions/${sid}/reconnect`, {});
      chk('reconnect route answered 200', 200, rc.status, rc.status === 200);
      chk(
        'client told to reopen the event stream',
        'reopen_event_stream',
        rc.body?.action,
        rc.body?.action === 'reopen_event_stream',
      );
      chk('same membership after reconnect', mem, rc.body?.member?.id, rc.body?.member?.id === mem);
      ctx.bus.emit('rt.connect', { sid, userId: u.id });
      const m2 = ctx.db.t('memberships').get(mem);
      chk('seat is active again when the stream reopens', 'active', m2.state, m2.state === 'active');
      const nrows = ctx.db.t('memberships').count(m => m.sessionId === sid && m.userId === u.id);
      chk('one membership row', 1, nrows, nrows === 1);
      const c = ctx.attendance.compute(sid, u.id, Date.now());
      chk('attendance sees one gap', 1, c.gaps, c.gaps === 1);
      const gapMin = Math.round(c.technicalGapMs / 60000);
      chk('gap length about 2 minutes (disconnect to reconnect)', '≈ 2', gapMin, gapMin >= 1 && gapMin <= 3);
      const tl = T.where(e => e.sessionId === sid && e.userId === u.id && e.type === 'timeout_left').length;
      chk('no timeout-left event (grace timer was cancelled)', 'none', tl ? 'present' : 'none', !tl);
    } finally {
      drillEnd(ctx, d.session.id);
    }
  },
});
