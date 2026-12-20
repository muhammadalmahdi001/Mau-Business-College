// B8-121: the browser downloads a known number of bytes from the server and reports the speed in Mbit/s.
import crypto from 'node:crypto';
import { multi, sget, b8t, clamp } from '../../../lib/b8.js';
export default multi({
  id: 'bandwidth-probe',
  code: 'B8-121',
  group: 'browser8',
  order: 1809,
  who: ['student', 'trainer', 'admin'],
  liveGlobal: 'live/b8-121-bandwidth.js',
  name: 'Bandwidth probe: measured download speed, not guessed from the network type',
  summary:
    'After sign-in the browser downloads 256 KB of incompressible bytes (1 to 1024 KB can be requested) and divides size by time, then reports Mbit/s. The server keeps each person’s latest figure for 7 days and shows staff how many students are below 1.5 Mbit/s, the level at which video needs the low-bandwidth profile. Costs about a quarter of a megabyte of mobile data per run, once per sign-in.',
  actions: [
    sget(
      'Speeds',
      '/api/v1/b8/browser/bandwidth-summary',
      {
        type: 'table',
        rows: 'rows',
        cols: [
          { key: 'name', label: 'Person' },
          { key: 'mbps', label: 'Mbit/s' },
          { key: 'band', label: 'Video profile' },
        ],
        note: 'summary',
      },
      { auto: true, who: ['trainer', 'admin'] },
    ),
  ],
  routes(ctx) {
    const R = b8t(ctx)('bandwidth');
    const block = crypto.randomBytes(1048576);
    const band = m => (m < 1.5 ? 'low-bandwidth' : m < 4 ? 'standard' : 'full');
    ctx.route('GET', '/api/v1/b8/browser/probe', { need: 'any' }, r => {
      const kb = Math.round(clamp(r.query.kb, 256, 1, 1024));
      return {
        __raw: {
          body: block.subarray(0, kb * 1024),
          headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store' },
        },
      };
    });
    ctx.route('POST', '/api/v1/b8/browser/bandwidth', { need: 'any', status: 201 }, r => {
      const b = ctx.validate(r.body, { kb: 'int:1..1024', ms: 'int:1..600000' });
      const mbps = Math.round(((b.kb * 8) / 1024 / (b.ms / 1000)) * 10) / 10;
      const x = R.find(y => y.userId === r.user.id);
      if (x) R.update(x.id, { mbps, at: Date.now() });
      else R.insert({ userId: r.user.id, mbps, at: Date.now() });
      for (const y of R.where(y => Date.now() - y.at > 7 * 86400000)) R.remove(y.id);
      return { mbps, band: band(mbps) };
    });
    ctx.route(
      'GET',
      '/api/v1/b8/browser/bandwidth-summary',
      { need: 'any', roles: ['trainer', 'admin'] },
      () => {
        const rows = R.all()
          .map(x => ({ name: ctx.kit.userName(x.userId), mbps: x.mbps, band: band(x.mbps) }))
          .sort((a, b) => a.mbps - b.mbps);
        return {
          rows,
          low: rows.filter(x => x.band === 'low-bandwidth').length,
          summary: `${rows.length} measured; ${rows.filter(x => x.band === 'low-bandwidth').length} below 1.5 Mbit/s.`,
        };
      },
    );
  },
});
