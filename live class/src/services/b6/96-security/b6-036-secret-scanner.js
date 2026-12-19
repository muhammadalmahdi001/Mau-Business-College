// B6-036: searches source and configuration files for committed secrets: private key blocks, cloud keys, bearer tokens and long values assigned to names such as secret or password.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, tbl } from '../../../lib/b6.js';
const RULES = [
  ['private key block', /-----BEGIN (RSA |EC |OPENSSH |)PRIVATE KEY-----/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['bearer token literal', /Bearer\s+[A-Za-z0-9\-_=]{24,}\.[A-Za-z0-9\-_=]{10,}/],
  [
    'secret-like assignment',
    /\b(secret|password|passwd|api[_-]?key|token)\b['"]?\s*[:=]\s*['"][A-Za-z0-9+/=_\-]{20,}['"]/i,
  ],
];
const walk = (d, o = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', '.git', 'data'].includes(e.name)) continue;
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, o);
    else if (/\.(js|mjs|json|env|yml|yaml|md|html|txt|example)$/.test(e.name) && fs.statSync(p).size < 2e6)
      o.push(p);
  }
  return o;
};
export default svc({
  id: 'secret-scanner',
  code: 'B6-036',
  group: 'security6',
  order: 655,
  who: ['admin'],
  name: 'Secret scanner: committed keys, tokens and passwords found in project files',
  closes: { 'LC-392': ['P', 'Committed-secret scan available'] },
  st: 'P',
  limit:
    'Heuristic. It will miss secrets that look like ordinary text and may flag test fixtures; every finding needs a person to confirm. Values are masked in the output.',
  summary:
    'Reads every text file in the project (not the data directory) and reports file, line and rule. Matched values are masked to their first four characters.',
  actions: [
    get(
      'Findings',
      '/api/v1/b6/security/secret-scan',
      tbl('rows', 'file|File', 'line|Line', 'rule|Rule', 'sample|Sample'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/security/secret-scan', { need: 'admin' }, () => {
      const rows = [];
      const files = walk(ctx.cfg.root);
      for (const f of files) {
        fs.readFileSync(f, 'utf8')
          .split('\n')
          .forEach((ln, i) => {
            if (ln.length > 3000) return;
            for (const [rule, re] of RULES) {
              const m = re.exec(ln);
              if (m)
                rows.push({
                  file: path.relative(ctx.cfg.root, f),
                  line: i + 1,
                  rule,
                  sample: m[0].slice(0, 4) + '…',
                });
            }
          });
      }
      return { files: files.length, rows: rows.slice(0, 300), total: rows.length };
    });
  },
});
