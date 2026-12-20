// B7-102: how fast pages feel on real phones — loading, responsiveness and layout shift — summarised at the 75th percentile with Google’s good/poor lines.
import { svc, get, tbl, b7t, quantile, round } from '../../../lib/b7.js';
const LIM = { LCP: [2500, 4000], INP: [200, 500], CLS: [0.1, 0.25], TTFB: [800, 1800] };
export default svc({
  id: 'web-vitals-collector',
  code: 'B7-102',
  group: 'platform7',
  order: 984,
  who: ['student', 'trainer', 'admin'],
  st: 'B',
  liveGlobal: 'live/b7-102-web-vitals.js',
  name: 'Web vitals collector: real-device loading, responsiveness and layout-shift measurements at p75',
  summary:
    'Browsers post LCP, INP, CLS and TTFB (numbers only, no identity) when the tab is hidden. The latest 400 values per metric and device class (phone/desktop) are kept; the summary gives count, median, p75 and the rating against the usual lines (LCP 2.5 s/4 s, INP 200/500 ms, CLS 0.1/0.25, TTFB 0.8/1.8 s). The endpoint is public but limited to 30 posts a minute per address.',
  actions: [
    get(
      'Vitals',
      '/api/v1/b7/client/vitals',
      tbl('rows', 'metric|Metric', 'device|Device', 'n|Samples', 'median|Median', 'p75|p75', 'rating|Rating'),
      { who: ['admin'], auto: true },
    ),
  ],
  init(ctx) {
    const T = b7t(ctx)('vitals');
    const hits = new Map();
    ctx.route('POST', '/api/v1/b7/client/vitals', { public: true, status: 202, maxBytes: 4000 }, r => {
      const now = Date.now();
      const h = (hits.get(r.ip) || []).filter(t => now - t < 60000);
      if (h.length >= 30) return { dropped: true };
      h.push(now);
      hits.set(r.ip, h);
      const b = ctx.validate(r.body, { metrics: 'arr:1..4', device: 'enum:phone|desktop' });
      for (const m of b.metrics) {
        if (!m || !LIM[m.name] || !Number.isFinite(+m.value) || +m.value < 0 || +m.value > 600000) continue;
        T.insert({ metric: m.name, device: b.device, value: +m.value });
      }
      const all = T.all();
      if (all.length > 3200)
        for (const x of all.sort((a, c) => a.createdAt - c.createdAt).slice(0, all.length - 3200))
          T.remove(x.id);
      return { ok: true };
    });
    ctx.route('GET', '/api/v1/b7/client/vitals', { need: 'admin' }, () => {
      const rows = [];
      for (const metric of Object.keys(LIM))
        for (const device of ['phone', 'desktop']) {
          const v = T.where(x => x.metric === metric && x.device === device)
            .slice(-400)
            .map(x => x.value);
          if (!v.length) continue;
          const p75 = quantile(v, 0.75);
          const [g, p] = LIM[metric];
          rows.push({
            metric,
            device,
            n: v.length,
            median: round(quantile(v, 0.5), metric === 'CLS' ? 3 : 0),
            p75: round(p75, metric === 'CLS' ? 3 : 0),
            rating: p75 <= g ? 'good' : p75 <= p ? 'needs improvement' : 'poor',
          });
        }
      return { rows };
    });
  },
});
