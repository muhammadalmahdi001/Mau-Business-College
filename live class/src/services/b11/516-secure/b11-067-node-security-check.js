// B11-067: is the running Node.js behind a security release? Checked against the Node.js project's own release index (LC-391).
import { multi, sget } from '../../../lib/b11.js';
const cmp = (a, b) => {
  const A = a.replace(/^v/, '').split('.').map(Number),
    B = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) if (A[i] !== B[i]) return A[i] - B[i];
  return 0;
};
export function assess(index, running) {
  const major = running.replace(/^v/, '').split('.')[0];
  const mine = index.filter(x => x.version.replace(/^v/, '').split('.')[0] === major);
  if (!mine.length)
    return {
      known: false,
      running,
      note: 'This major version is not in the release index (end of life or too new).',
    };
  const newest = mine.sort((a, b) => cmp(b.version, a.version))[0];
  const behindSecurity = mine.filter(x => cmp(x.version, running) > 0 && x.security).map(x => x.version);
  const eol = !!(mine.find(x => x.lts) && false);
  return {
    known: true,
    running,
    newestInMajor: newest.version,
    behind: cmp(newest.version, running) > 0,
    securityReleasesMissed: behindSecurity,
    ok: behindSecurity.length === 0,
    eol,
  };
}
export default multi({
  id: 'node-security-check',
  code: 'B11-067',
  group: 'secure11',
  order: 4167,
  who: ['admin'],
  st: 'K',
  limit:
    'NEEDS INTERNET: from the server press “Check Node.js”; it fetches https://nodejs.org/dist/index.json. The comparison logic is tested with a stand-in index.',
  closes: {
    'LC-391': [
      'K',
      'The only dependency of this system is the Node.js runtime; it is compared with the Node.js project’s own release index for missed security releases (needs internet), complementing the supplied-file advisory import',
    ],
  },
  name: 'Node.js security release check',
  summary:
    'The platform has no third-party packages, so its supply-chain risk is the Node.js runtime. This fetches the official release index, finds the newest release of the running major version, and lists every security release newer than the one running, with an alert when any is missed.',
  actions: [
    sget('Check Node.js', '/api/v1/b11/security/node', { type: 'kv', path: 'result' }, { who: ['admin'] }),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b11/security/node', { need: 'admin' }, async () => {
      const url = process.env.LC_NODE_INDEX_URL || 'https://nodejs.org/dist/index.json';
      let idx;
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error('http_' + res.status);
        idx = await res.json();
      } catch (e) {
        return { result: { checked: false, error: e.message } };
      }
      const out = assess(idx, process.version);
      if (out.known && !out.ok)
        ctx.kit.alert({
          kind: 'node.security',
          key: 'node:' + out.newestInMajor,
          severity: 'critical',
          text:
            'Node.js ' +
            process.version +
            ' is behind security release(s): ' +
            out.securityReleasesMissed.join(', '),
          ttlMs: 86400000,
        });
      return { result: { checked: true, ...out } };
    });
  },
});
