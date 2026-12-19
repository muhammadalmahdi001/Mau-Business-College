// B6-035: reads this project’s own source and reports risky constructs: eval, dynamic Function, shell execution, weak hashes, Math.random used for secrets, disabled TLS checks.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, tbl } from '../../../lib/b6.js';
const RULES = [
  ['eval', /\beval\s*\(/, 'high'],
  ['dynamic Function', /new Function\s*\(/, 'high'],
  ['shell execution', /\b(exec|execSync|spawn|execFile)\s*\(/, 'medium'],
  ['md5/sha1 hash', /createHash\(['"](md5|sha1)['"]\)/, 'medium'],
  ['Math.random for a secret', /(token|secret|nonce|password|key)[^\n;]{0,40}Math\.random\(\)/i, 'high'],
  ['TLS verification off', /rejectUnauthorized\s*:\s*false|NODE_TLS_REJECT_UNAUTHORIZED/, 'high'],
  ['innerHTML in frontend', /\.innerHTML\s*=/, 'medium'],
];
const walk = (d, o = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', 'data', '.git'].includes(e.name)) continue;
    const p = path.join(d, e.name);
    e.isDirectory() ? walk(p, o) : /\.(js|mjs)$/.test(e.name) && o.push(p);
  }
  return o;
};
export default svc({
  id: 'source-security-scan',
  code: 'B6-035',
  group: 'security6',
  order: 654,
  who: ['admin'],
  st: 'P',
  name: 'Source security scan: risky constructs found in this project’s own code',
  closes: {
    'LC-392': [
      'P',
      'Static scan for risky code patterns; the wider secure-development process is organisational',
    ],
  },
  limit:
    'Pattern matching on source text: it finds constructs, it does not prove exploitability, and it is not a substitute for code review or a full static-analysis tool. Findings in tools/ are reported but expected (build scripts).',
  summary:
    'Scans every .js file under src, frontend, tools and server.js against seven rules and lists file, line, rule and severity. Shell execution in B6-003 (chattr) is the only intended use in src.',
  actions: [
    get(
      'Findings',
      '/api/v1/b6/security/source-scan',
      tbl('rows', 'file|File', 'line|Line', 'rule|Rule', 'severity|Severity'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/security/source-scan', { need: 'admin' }, () => {
      const root = ctx.cfg.root;
      const files = [
        ...walk(path.join(root, 'src')),
        ...walk(path.join(root, 'frontend')),
        ...walk(path.join(root, 'tools')),
        path.join(root, 'server.js'),
      ].filter(f => fs.existsSync(f));
      const rows = [];
      for (const f of files) {
        const L = fs.readFileSync(f, 'utf8').split('\n');
        L.forEach((ln, i) => {
          if (ln.length > 4000) return;
          for (const [rule, re, sev] of RULES)
            if (re.test(ln)) rows.push({ file: path.relative(root, f), line: i + 1, rule, severity: sev });
        });
      }
      return {
        files: files.length,
        rows: rows.slice(0, 500),
        total: rows.length,
        bySeverity: rows.reduce((a, x) => ((a[x.severity] = (a[x.severity] || 0) + 1), a), {}),
      };
    });
  },
});
