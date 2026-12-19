// B5-089: from real read times, which reminder lead time (minutes before class) gets read before the class starts most often.
import { svc, get, tbl } from '../../../lib/b5.js';
const BK = [
  ['under 15 min', 0, 15],
  ['15–30 min', 15, 30],
  ['30–60 min', 30, 60],
  ['1–3 h', 60, 180],
  ['over 3 h', 180, 1e9],
];
export default svc({
  id: 'reminder-lead-time-optimiser',
  code: 'B5-089',
  group: 'comms3',
  order: 443,
  st: 'P',
  who: ['admin'],
  name: 'Reminder lead-time optimiser: when reminders are read before class',
  limit:
    'Depends on the read times from B5-088, which are “marked read” times; it needs a few weeks of reminders with read marks before the recommendation means anything (the response says how many samples it used).',
  summary:
    'For notifications tied to a class that have a recorded read time: groups them by how long before the class they were sent and reports the share read before the class began. The bucket with the best share (at least 5 samples) is recommended as the reminder lead time.',
  actions: [
    get(
      'Optimise',
      '/api/v1/b5/comms/lead-time',
      tbl(
        'rows',
        'bucket|Sent before class',
        'n|Samples',
        'readBeforePct|Read before start %',
        'medianReadAfterMin|Median read delay (min)',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b5/comms/lead-time', { need: 'admin' }, r => {
      const rd = new Map(
        ctx.db
          .t('b5_notif_read')
          .all()
          .map(x => [x.nid, x.readAt]),
      );
      const b = BK.map(() => ({ n: 0, before: 0, d: [] }));
      let used = 0;
      for (const n of ctx.db.t('notifications').where(n => n.sessionId && rd.has(n.id))) {
        const s = ctx.db.t('sessions').get(n.sessionId);
        if (!s) continue;
        const lead = (s.plannedStart - n.createdAt) / 60000;
        if (lead < 0) continue;
        const i = BK.findIndex(x => lead >= x[1] && lead < x[2]);
        b[i].n++;
        used++;
        if (rd.get(n.id) <= s.plannedStart) b[i].before++;
        b[i].d.push((rd.get(n.id) - n.createdAt) / 60000);
      }
      const rows = BK.map((x, i) => ({
        bucket: x[0],
        n: b[i].n,
        readBeforePct: b[i].n ? Math.round((1000 * b[i].before) / b[i].n) / 10 : null,
        medianReadAfterMin: b[i].n ? Math.round(ctx.kit.stats.median(b[i].d)) : null,
      }));
      const best = rows.filter(x => x.n >= 5).sort((a, c) => c.readBeforePct - a.readBeforePct)[0];
      return {
        samples: used,
        rows,
        recommendation: best
          ? `Send reminders ${best.bucket} before class (${best.readBeforePct}% read in time).`
          : 'Not enough samples yet (need 5 in a bucket).',
      };
    });
  },
});
