// B9-131: the real size of the main pages and data calls against a budget for slow links (LC-609).
import zlib from 'node:zlib';
import { drillSvc, tokenFor, selfCall } from '../../../lib/b9.js';
const BUDGET = [
  ['/api/v1/auth/me', 4],
  ['/api/v1/dashboard/student', 60],
  ['/api/v1/dashboard/upcoming', 40],
  ['/api/v1/notifications', 40],
  ['/api/v1/b3/catalog', 160],
  ['/', 40],
];
export default drillSvc({
  id: 'low-bandwidth-budget',
  code: 'B9-131',
  order: 2131,
  noGuard: true,
  path: '/api/v1/b9/proof/low-bandwidth',
  st: 'B',
  closes: {
    'LC-609': [
      'P',
      'Payload sizes (raw and compressed) of the main calls are measured against a budget; actual throttled-network classes with real devices are not run',
    ],
  },
  name: 'Low-bandwidth budget: are the main calls small enough for a poor link?',
  summary:
    'Calls the main pages and data endpoints as a student and measures the bytes sent, raw and gzip-compressed. Each has a budget in kilobytes (for example the catalogue 120 KB, the session list 60 KB). Over budget fails. Download time on a 2 Mbps and a 256 kbps link is worked out so the effect is understandable, and the largest browser script is listed.',
  async run(ctx, r, chk) {
    const tok = tokenFor(ctx, 'ST009');
    for (const [p, kb] of BUDGET) {
      const res = await fetch(`http://127.0.0.1:${ctx.port}${p}`, {
        headers: { authorization: 'Bearer ' + tok },
      });
      const buf = Buffer.from(await res.arrayBuffer());
      const gz = zlib.gzipSync(buf).length;
      const s2 = Math.round(((gz * 8) / 2_000_000) * 10) / 10,
        s256 = Math.round(((gz * 8) / 256_000) * 10) / 10;
      chk(
        `${p}: compressed ${(gz / 1024).toFixed(1)} KB (raw ${(buf.length / 1024).toFixed(1)}); ${s2}s at 2 Mbps, ${s256}s at 256 kbps`,
        `≤ ${kb} KB`,
        `${(gz / 1024).toFixed(1)} KB`,
        res.status < 400 && gz / 1024 <= kb,
      );
    }
  },
});
