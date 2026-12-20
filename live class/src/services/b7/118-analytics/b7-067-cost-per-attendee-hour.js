// B7-067: an estimate of what each class cost in data and storage per hour a student actually attended, from measured bandwidth and stored recordings.
import { svc, get, tbl, F, round } from '../../../lib/b7.js';
export default svc({
  id: 'cost-per-attendee-hour',
  code: 'B7-067',
  group: 'analytics7',
  order: 906,
  who: ['admin'],
  name: 'Cost per attendee-hour: estimated data and storage cost of each class from measured bandwidth and stored recordings',
  summary:
    'Attendee-hours come from attendance (minutes present). Data is estimated from the mean reported bandwidth of each student times their minutes present; storage from the size of the class’s recording chunks. Prices per GB are settings (KES). The numbers are estimates meant for comparing classes, not for invoicing.',
  actions: [
    get(
      'Cost by class',
      '/api/v1/b7/analytics/cost-per-attendee-hour',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'title', label: 'Class' },
          { key: 'attendeeHours', label: 'Attendee-hours' },
          { key: 'dataGb', label: 'Data GB' },
          { key: 'storageGb', label: 'Storage GB' },
          { key: 'costKes', label: 'Cost (KES)' },
          { key: 'perHourKes', label: 'KES per attendee-hour' },
        ],
        note: 'rates',
      },
      {
        auto: true,
        fields: [
          F.cohort({ optional: true }),
          F.num('kesPerGbData', 'KES per GB data', 12),
          F.num('kesPerGbMonthStorage', 'KES per GB-month storage', 3),
        ],
      },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b7/analytics/cost-per-attendee-hour', { need: 'admin' }, r => {
      const dRate = +r.query.kesPerGbData || 12,
        sRate = +r.query.kesPerGbMonthStorage || 3;
      const rows = [];
      for (const s of ctx.kit.endedSessions({ cohortId: r.query.cohortId }).slice(-60)) {
        const c = ctx.kit.cls(s);
        if (c.drill) continue;
        const att = ctx.db.t('attendance').where(a => a.sessionId === s.id && a.computed?.attendedMs);
        if (!att.length) continue;
        const hours = att.reduce((x, a) => x + a.computed.attendedMs / 3600000, 0);
        const q = ctx.db.t('quality').where(x => x.sessionId === s.id);
        const kbps = new Map();
        for (const x of q) {
          const e = kbps.get(x.userId) || { n: 0, sum: 0 };
          e.n++;
          e.sum += +x.kbps || 0;
          kbps.set(x.userId, e);
        }
        const avgAll = q.length ? q.reduce((x, y) => x + (+y.kbps || 0), 0) / q.length : 400;
        let bits = 0;
        for (const a of att) {
          const e = kbps.get(a.userId);
          const k = e && e.n ? e.sum / e.n : avgAll;
          bits += (k * 1000 * a.computed.attendedMs) / 1000;
        }
        const dataGb = bits / 8 / 1e9;
        const bytes = ctx.db
          .t('recordings')
          .where(x => x.sessionId === s.id)
          .reduce((t, x) => t + (x.chunks || []).reduce((u, ch) => u + ch.size, 0), 0);
        const storageGb = bytes / 1e9;
        const cost = dataGb * dRate + storageGb * sRate;
        rows.push({
          title: c.title,
          attendeeHours: round(hours, 1),
          dataGb: round(dataGb, 2),
          storageGb: round(storageGb, 3),
          costKes: round(cost, 0),
          perHourKes: hours ? round(cost / hours, 1) : null,
        });
      }
      return { rows, rates: `Data ${dRate} KES/GB, storage ${sRate} KES/GB-month. Estimates only.` };
    });
  },
});
