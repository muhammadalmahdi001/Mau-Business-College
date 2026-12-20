// B4-022: one traffic-light score for the live room from the last five minutes of quality, drops, reconnects, waiting hands and confusion signals.
import { svc, get, tbl, kv, lib } from '../../../lib/b4.js';
export default svc({
  id: 'room-health-strip',
  code: 'B4-022',
  group: 'live',
  order: 232,
  scope: 'session',
  who: ['staff'],
  live: 'live/b4-022-room-health.js',
  name: 'Room health strip: 0–100 traffic light with reasons',
  summary:
    'Score = 100 − 40 × poor-tier share − 6 × disconnected members (max 30) − 4 × reconnects in 5 min (max 20) − 3 × hands waiting beyond 3 (max 15) − 15 × confusion share. Green ≥ 75, amber 50–74, red < 50. Every deduction is listed. The class page shows it as a strip for staff.',
  actions: [
    get(
      'Room health now',
      '/api/v1/sessions/:sid/b4/room-health',
      tbl('reasons', 'what|Factor', 'value|Value', 'penalty|Penalty'),
      { auto: true, who: ['staff'] },
    ),
  ],
  init(ctx) {
    const T = n => ctx.db.t(n);
    const { stats } = ctx.kit;
    ctx.route('GET', '/api/v1/sessions/:sid/b4/room-health', { need: 'staff' }, r => {
      const sid = r.session.id,
        now = Date.now(),
        w = 5 * 60000;
      const q = T('quality').where(x => x.sessionId === sid && x.ts > now - w);
      const poor = q.length ? q.filter(x => x.tier === 'poor').length / q.length : 0;
      const disc = ctx.kit.membersOf(sid, m => m.state === 'disconnected').length;
      const rec = T('mevents').count(e => e.sessionId === sid && e.type === 'reconnected' && e.ts > now - w);
      const hands = ctx.sstate(sid, 'hands', { queue: [] }).queue.length;
      const sg = (ctx.b3?.activity?.state(sid).signals || []).filter(x => x.ts > now - w);
      const conf = sg.length
        ? sg.filter(x => ['confused', 'slower'].includes(x.signal)).length / sg.length
        : 0;
      const reasons = [
        { what: 'poor-tier share', value: stats.round(poor, 2), penalty: stats.round(40 * poor, 1) },
        { what: 'disconnected members', value: disc, penalty: Math.min(30, 6 * disc) },
        { what: 'reconnects (5 min)', value: rec, penalty: Math.min(20, 4 * rec) },
        { what: 'hands waiting beyond 3', value: hands, penalty: Math.min(15, 3 * Math.max(0, hands - 3)) },
        { what: 'confusion share', value: stats.round(conf, 2), penalty: stats.round(15 * conf, 1) },
      ];
      const score = Math.max(0, Math.round(100 - reasons.reduce((a, x) => a + x.penalty, 0)));
      return {
        score,
        light: score >= 75 ? 'green' : score >= 50 ? 'amber' : 'red',
        reasons: reasons.filter(x => x.penalty > 0),
      };
    });
  },
});
