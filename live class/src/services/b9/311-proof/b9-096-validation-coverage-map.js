// B9-096: static map of every state-changing route: does the handler validate the request body before using it? (LC-371)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drillSvc } from '../../../lib/b9.js';
const SVC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const walk = (d, o = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    e.isDirectory() ? walk(p, o) : e.name.endsWith('.js') && o.push(p);
  }
  return o;
};
export const mapRoutes = () => {
  const out = [];
  for (const f of walk(SVC)) {
    const src = fs.readFileSync(f, 'utf8');
    const parts = src.split(/ctx\.route\(/).slice(1);
    for (const p of parts) {
      const m = /^'(POST|PUT|PATCH|DELETE)',\s*'([^']+)'/.exec(p);
      if (!m) continue;
      const chunk = p.slice(0, 2500).split(/ctx\.route\(/)[0];
      out.push({
        file: path.relative(SVC, f),
        method: m[1],
        path: m[2],
        usesBody: /\br\.body\b/.test(chunk),
        validated: /validate\(|sanitizePolicy|schema\(|checkBody\(|clamp\(|HttpError\(400/.test(chunk),
      });
    }
  }
  return out;
};
export default drillSvc({
  id: 'validation-coverage-map',
  code: 'B9-096',
  order: 2096,
  noGuard: true,
  path: '/api/v1/b9/proof/validation-map',
  closes: {
    'LC-371': [
      'P',
      'Static map shows which body-reading routes validate input; routes found without validation are listed as failures to fix',
    ],
  },
  st: 'B',
  name: 'Validation coverage map: which write routes check their input',
  summary:
    'Reads every service source and, for each POST, PUT, PATCH and DELETE route that reads the request body, checks that the handler passes it through the validator, the policy sanitiser or an explicit range clamp / 400 refusal before use. Routes that read a body without validating are listed as failing rows (first 25). Coverage is a static approximation: a handler that validates in a helper function defined elsewhere is reported and needs a human look.',
  async run(ctx, r, chk) {
    const all = mapRoutes(),
      withBody = all.filter(x => x.usesBody),
      bad = withBody.filter(x => !x.validated);
    chk('state-changing routes found in source', '> 100', all.length, all.length > 100);
    chk('routes that read a body', '> 50', withBody.length, withBody.length > 50);
    const pct = withBody.length
      ? Math.round((1000 * (withBody.length - bad.length)) / withBody.length) / 10
      : 100;
    chk('share of body-reading routes that validate', '≥ 90%', pct + '%', pct >= 90);
    for (const x of bad.slice(0, 25))
      chk(`${x.method} ${x.path} reads its body without a validator`, 'validated', x.file, false);
  },
});
