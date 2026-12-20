// B8-115: a small badge showing how fast the server answers (Good / Fair / Poor / Offline), and the same numbers for staff.
import { multi, sget, b8t, mean } from '../../../lib/b8.js';
export default multi({
  id: 'rtt-quality-badge',
  code: 'B8-115',
  group: 'browser8',
  order: 1803,
  who: ['student', 'trainer', 'admin'],
  liveGlobal: 'live/b8-115-rtt-badge.js',
  name: 'Connection badge: round-trip time to the server, always visible',
  summary:
    'Every 10 seconds the browser times a tiny request to the server and shows the median of the last 12 in a corner badge: under 100 ms Good, under 300 ms Fair, slower Poor, and Offline when the request fails. Every 12 samples the median is reported; staff see the share of people on Poor connections and the median per person so they can slow down for them.',
  actions: [
    sget(
      'Connection quality',
      '/api/v1/b8/browser/rtt-summary',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'name', label: 'Person' },
          { key: 'medianMs', label: 'Median ms' },
          { key: 'grade', label: 'Grade' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const R = b8t(ctx)('rtt');
    const grade = ms => (ms < 100 ? 'Good' : ms < 300 ? 'Fair' : 'Poor');
    ctx.route('GET', '/api/v1/b8/browser/ping', { need: 'any' }, () => ({
      __raw: {
        body: JSON.stringify({ t: Date.now() }),
        headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
      },
    }));
    ctx.route('POST', '/api/v1/b8/browser/rtt', { need: 'any', status: 201 }, r => {
      const b = ctx.validate(r.body, { medianMs: 'int:0..60000', samples: 'int:1..100' });
      R.insert({ userId: r.user.id, medianMs: b.medianMs, samples: b.samples });
      for (const x of R.where(x => Date.now() - x.createdAt > 86400000)) R.remove(x.id);
      return { grade: grade(b.medianMs) };
    });
    ctx.route('GET', '/api/v1/b8/browser/rtt-summary', { need: 'any', roles: ['trainer', 'admin'] }, () => {
      const by = new Map();
      for (const x of R.all()) (by.get(x.userId) || by.set(x.userId, []).get(x.userId)).push(x.medianMs);
      const rows = [...by]
        .map(([u, a]) => {
          const m = Math.round(mean(a));
          return { name: ctx.kit.userName(u), medianMs: m, grade: grade(m) };
        })
        .sort((a, b) => b.medianMs - a.medianMs);
      return {
        rows,
        poor: rows.filter(x => x.grade === 'Poor').length,
        summary: `${rows.length} person(s) reported in the last 24 h; ${rows.filter(x => x.grade === 'Poor').length} on a poor connection.`,
      };
    });
  },
});
