// B6-090: scans the source for every environment variable the server reads and lists its name, default and file, so the deployment checklist is generated, not remembered.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, tbl } from '../../../lib/b6.js';
const walk = (d, o = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    if (['node_modules', 'data', '.git'].includes(e.name)) continue;
    const p = path.join(d, e.name);
    e.isDirectory() ? walk(p, o) : /\.m?js$/.test(e.name) && o.push(p);
  }
  return o;
};
export default svc({
  id: 'environment-variable-spec',
  code: 'B6-090',
  group: 'docs6',
  order: 755,
  who: ['admin'],
  name: 'Environment variable specification generated from source',
  closes: { 'LC-615': ['B', 'Deployment settings listed from the code that reads them'] },
  summary:
    'Finds every process.env.NAME in src and server.js, with the default written next to it when there is one and whether the value looks secret (key, secret, password).',
  actions: [
    get(
      'Variables',
      '/api/v1/b6/docs/env-spec',
      tbl('rows', 'name|Variable', 'default|Default in code', 'secret|Secret|bool', 'files|Read in'),
      { auto: true },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/docs/env-spec', { need: 'admin' }, () => {
      const m = new Map();
      for (const f of [...walk(path.join(ctx.cfg.root, 'src')), path.join(ctx.cfg.root, 'server.js')]) {
        const t = fs.readFileSync(f, 'utf8');
        for (const x of t.matchAll(
          /process\.env\.([A-Z][A-Z0-9_]+)(?:\s*\|\|\s*('[^']*'|"[^"]*"|[\w.]+))?/g,
        )) {
          const e = m.get(x[1]) || { name: x[1], default: '', files: new Set() };
          if (x[2] && !e.default) e.default = x[2].slice(0, 40);
          e.files.add(path.relative(ctx.cfg.root, f).split('/').slice(-1)[0]);
          m.set(x[1], e);
        }
      }
      return {
        rows: [...m.values()]
          .map(e => ({
            name: e.name,
            default: e.default,
            secret: /(KEY|SECRET|PASSWORD|TOKEN)/.test(e.name),
            files: [...e.files].slice(0, 3).join(', '),
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
  },
});
