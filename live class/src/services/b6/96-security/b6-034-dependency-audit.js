// B6-034: lists every package the project depends on, checks the Node.js version against its published end-of-life date, and matches packages against an advisory file you provide.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, tbl } from '../../../lib/b6.js';
const EOL = { 18: '2025-04-30', 20: '2026-04-30', 22: '2027-04-30', 24: '2028-04-30' };
export default svc({
  id: 'dependency-audit',
  code: 'B6-034',
  group: 'security6',
  order: 653,
  who: ['admin'],
  st: 'P',
  name: 'Dependency audit: package inventory, Node end-of-life check and advisory-file matching',
  closes: { 'LC-391': ['P', 'Inventory and runtime EOL checked; advisories only from a supplied file'] },
  limit:
    'No online advisory feed is queried (no network). Provide advisories.json ([{package, below, id, severity}]) in the data directory to match against. The Node end-of-life table is fixed in the code and needs updating each year.',
  summary:
    'Reads package.json (this project has no runtime dependencies), checks the running Node major against its end-of-life date, and compares any dependencies with data/advisories.json.',
  actions: [
    get(
      'Findings',
      '/api/v1/b6/security/dependencies',
      tbl('rows', 'item|Item', 'status|Status', 'detail|Detail'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/security/dependencies', { need: 'admin' }, () => {
      const pkg = JSON.parse(fs.readFileSync(path.join(ctx.cfg.root, 'package.json'), 'utf8'));
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      const rows = [];
      const major = Number(process.versions.node.split('.')[0]);
      const eol = EOL[major];
      rows.push({
        item: 'Node.js ' + process.versions.node,
        status: !eol ? 'unknown' : Date.now() > Date.parse(eol) ? 'END OF LIFE' : 'supported',
        detail: eol ? 'End of life ' + eol : 'Major version not in the table',
      });
      rows.push({
        item: 'Required by package.json',
        status: pkg.engines?.node || 'not declared',
        detail: '',
      });
      const af = path.join(ctx.cfg.dataDir, 'advisories.json');
      const adv = fs.existsSync(af) ? JSON.parse(fs.readFileSync(af, 'utf8')) : null;
      const cmp = (a, b) => {
        const x = String(a)
            .replace(/^[^\d]*/, '')
            .split('.')
            .map(Number),
          y = String(b).split('.').map(Number);
        for (let i = 0; i < 3; i++) {
          if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
        }
        return 0;
      };
      for (const [n, v] of Object.entries(deps)) {
        const hits = (adv || []).filter(a => a.package === n && cmp(v, a.below) < 0);
        rows.push({
          item: n + '@' + v,
          status: hits.length ? 'VULNERABLE' : adv ? 'no match' : 'unchecked',
          detail: hits.map(h => `${h.id} (${h.severity}) fixed in ${h.below}`).join('; '),
        });
      }
      if (!Object.keys(deps).length)
        rows.push({
          item: 'npm dependencies',
          status: 'none',
          detail: 'Zero-dependency build: nothing to match',
        });
      rows.push({
        item: 'advisories.json',
        status: adv ? `${adv.length} advisories` : 'missing',
        detail: adv ? '' : 'Put one in ' + ctx.cfg.dataDir,
      });
      return { rows };
    });
  },
});
