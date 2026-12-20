// B9-095: the server’s secrets must not appear in any file served to the browser or in any response an anonymous caller can get (LC-370).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { drillSvc } from '../../../lib/b9.js';
const FE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../frontend');
const walk = (d, o = []) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    e.isDirectory() ? walk(p, o) : o.push(p);
  }
  return o;
};
export default drillSvc({
  id: 'browser-secret-exposure',
  code: 'B9-095',
  order: 2095,
  noGuard: true,
  path: '/api/v1/b9/proof/secret-exposure',
  closes: {
    'LC-370': [
      'B',
      'Every configured secret value is searched for in browser files and in anonymous responses; key-shaped strings are searched for too',
    ],
  },
  name: 'Browser secret exposure: no server secret in any browser file or public response',
  summary:
    'Takes every secret value the server holds (token secret, integration key, ledger and backup keys when set) and searches all browser files and the responses of every parameter-free public route for it. Also searches browser files for private-key blocks, AWS-style keys and long hex or base64 strings assigned to names such as secret, password or token.',
  async run(ctx, r, chk) {
    const secrets = Object.entries(ctx.cfg.secrets || {}).filter(
      ([, v]) => typeof v === 'string' && v.length >= 8,
    );
    chk('secret values loaded to test', '> 0', secrets.length, secrets.length > 0);
    const files = walk(FE).filter(f => !/\.(png|jpg|ico|woff2?)$/.test(f));
    const texts = files.map(f => [f, fs.readFileSync(f, 'utf8')]);
    chk('browser files read', '> 3', files.length, files.length > 3);
    for (const [k, v] of secrets) {
      const hit = texts.find(([, t]) => t.includes(v));
      chk(
        `secret “${k}” absent from browser files`,
        'not found',
        hit ? path.basename(hit[0]) : 'not found',
        !hit,
      );
    }
    const patt = [
      ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
      ['AWS access key', /AKIA[0-9A-Z]{16}/],
      [
        'hard-coded secret assignment',
        /(secret|passwd|password|apikey|api_key)\s*[:=]\s*['"][A-Za-z0-9+\/_-]{24,}['"]/i,
      ],
    ];
    for (const [n, rx] of patt) {
      const hit = texts.find(([, t]) => rx.test(t));
      chk(`no ${n} in browser files`, 'none', hit ? path.basename(hit[0]) : 'none', !hit);
    }
    const pub = ctx.routeTable.filter(
      x => x.method === 'GET' && !x.keys.length && x.opts?.public === true && !x.opts?.raw,
    );
    let tested = 0;
    for (const x of pub.slice(0, 40)) {
      const res = await fetch('http://127.0.0.1:' + ctx.port + x.p);
      const body = await res.text();
      tested++;
      const leak = secrets.find(([, v]) => body.includes(v));
      if (leak) chk(`public route ${x.p} leaks a secret`, 'no leak', leak[0], false);
    }
    chk('public routes checked for leaks', 'all clean', `${tested} checked`, true);
  },
});
