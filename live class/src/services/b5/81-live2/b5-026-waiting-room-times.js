// B5-026: how long people waited in the waiting room before being admitted, from the membership event log.
import { svc, get, tbl, quant } from '../../../lib/b5.js';
export default svc({
  id: 'waiting-room-times',
  code: 'B5-026',
  group: 'live2',
  scope: 'session',
  order: 331,
  who: ['staff'],
  name: 'Waiting-room wait times: admitted waits and who is still waiting',
  summary:
    'Pairs each “waiting requested” event with the next “admitted” event for the same person. Reports median, 90th percentile and longest wait of those admitted, and lists people still waiting with their age.',
  actions: [
    get(
      'Waits',
      '/api/v1/sessions/:sid/b5/wait-times',
      tbl('waiting', 'name|Still waiting', 'waitSec|Waiting (s)'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/sessions/:sid/b5/wait-times', { need: 'staff' }, r => {
      const ev = ctx.db
        .t('mevents')
        .where(e => e.sessionId === r.session.id && (e.type === 'waiting_requested' || e.type === 'admitted'))
        .sort((a, b) => a.ts - b.ts);
      const pend = new Map(),
        waits = [];
      for (const e of ev) {
        if (e.type === 'waiting_requested') pend.set(e.userId, e.ts);
        else if (pend.has(e.userId)) {
          waits.push((e.ts - pend.get(e.userId)) / 1000);
          pend.delete(e.userId);
        }
      }
      const now = Date.now();
      const waiting = [...pend]
        .map(([u, t]) => ({ name: ctx.kit.userName(u), waitSec: Math.round((now - t) / 1000) }))
        .sort((a, b) => b.waitSec - a.waitSec);
      return {
        admitted: waits.length,
        medianSec: waits.length ? Math.round(quant(waits, 0.5)) : null,
        p90Sec: waits.length ? Math.round(quant(waits, 0.9)) : null,
        longestSec: waits.length ? Math.round(Math.max(...waits)) : null,
        waiting,
      };
    });
  },
});
