// B4-073: why, when and how late classes get cancelled, from the state-machine history.
import { svc, get, tbl, F } from '../../../lib/b4.js';
export default svc({
  id: 'cancellation-analysis',
  code: 'B4-073',
  group: 'capacity',
  order: 305,
  who: ['admin'],
  name: 'Cancellation analysis: reasons, notice given and busiest weekdays',
  summary:
    'Reads every transition to “cancelled” in the last N days: counts by reason, by notice given (under 2 h, 2–24 h, over 24 h before the planned start) and by weekday of the planned class, and lists the leads with the most cancellations. Late cancellations hurt students most.',
  actions: [
    get(
      'Analyse',
      '/api/v1/b4/capacity/cancellations',
      tbl('reasons', 'reason|Reason', 'count|Cancellations'),
      { fields: [F.num('days', 'Look back (days)', 90)], note: 'noticeSummary' },
    ),
  ],
  init(ctx) {
    const { tz } = ctx.kit;
    const cnt = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    ctx.route('GET', '/api/v1/b4/capacity/cancellations', { need: 'admin' }, r => {
      const b = ctx.validate(r.query, { days: 'int:1..730?' });
      const since = Date.now() - (b.days || 90) * 86400000;
      const reasons = new Map(),
        notice = new Map(),
        wd = new Map(),
        leads = new Map();
      let n = 0;
      for (const h of ctx.db.t('sm_history').where(h => h.to === 'cancelled' && h.ts >= since)) {
        const s = ctx.db.t('sessions').get(h.sessionId);
        if (!s) continue;
        n++;
        cnt(reasons, h.reason || 'no reason recorded');
        const lead = (s.plannedStart - h.ts) / 3600000;
        cnt(notice, lead < 2 ? 'under 2 h' : lead < 24 ? '2–24 h' : 'over 24 h');
        cnt(wd, tz.WD[tz.parts(s.plannedStart).wd]);
        cnt(leads, ctx.kit.userName(ctx.kit.leadIdOf(s)));
      }
      const arr = m => [...m].map(([k, v]) => ({ k, v })).sort((a, c) => c.v - a.v);
      return {
        total: n,
        reasons: arr(reasons).map(x => ({ reason: x.k, count: x.v })),
        notice: arr(notice),
        weekdays: arr(wd),
        leads: arr(leads).slice(0, 5),
        noticeSummary: n
          ? `Short notice (under 24 h): ${(notice.get('under 2 h') || 0) + (notice.get('2–24 h') || 0)} of ${n}.`
          : 'No cancellations in this period.',
      };
    });
  },
});
