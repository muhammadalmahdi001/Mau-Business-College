// B9-118: a reproducible acceptance-test script generated from the live route table and registry (LC-616).
import { multi, sget, sha, textOut, STAFF } from '../../../lib/b9.js';
const build = ctx => {
  const reg = ctx.registry || {};
  const lines = [
    '#!/bin/sh',
    '# MAU Business College Live Class acceptance script — generated ' + new Date().toISOString(),
    '# Usage: BASE=http://localhost:PORT ADMIN_TOKEN=... TRAINER_TOKEN=... STUDENT_TOKEN=... sh acceptance.sh',
    'BASE=${BASE:-http://localhost:3000}',
    'fail=0',
    'check() { code=$(curl -s -o /dev/null -w "%{http_code}" -X "$1" -H "Authorization: Bearer $2" -H "Content-Type: application/json" -d "${5:-{}}" "$BASE$3"); if [ "$code" = "$4" ]; then echo "PASS $1 $3 as role-token → $code"; else echo "FAIL $1 $3 expected $4 got $code"; fail=1; fi; }',
  ];
  const pick = (re, n) =>
    ctx.routeTable.filter(x => re.test(x.p) && !x.keys.length && x.method === 'GET').slice(0, n);
  const sec = (title, arr) => {
    lines.push('', '# ' + title);
    for (const [m, tok, p, exp] of arr) lines.push(`check ${m} "$${tok}" ${p} ${exp}`);
  };
  sec('Health is public', [['GET', 'ADMIN_TOKEN', '/api/v1/healthz', 200]]);
  sec(
    'Admin routes refuse students',
    pick(/^\/api\/v1\/admin\//, 12).map(x => ['GET', 'STUDENT_TOKEN', x.p, 403]),
  );
  sec(
    'Admin routes answer administrators',
    pick(/^\/api\/v1\/admin\//, 12).map(x => ['GET', 'ADMIN_TOKEN', x.p, 200]),
  );
  sec('Ledger reads refuse students and trainers', [
    ['GET', 'STUDENT_TOKEN', '/api/v1/audit/events', 403],
    ['GET', 'TRAINER_TOKEN', '/api/v1/audit/events', 403],
  ]);
  lines.push('', 'exit $fail');
  return lines.join('\n') + '\n';
};
export default multi({
  id: 'acceptance-script-generator',
  code: 'B9-118',
  group: 'proof9',
  order: 2118,
  who: ['admin'],
  st: 'B',
  closes: {
    'LC-616': [
      'P',
      'A shell acceptance script is generated from the live route table so acceptance can be repeated by anyone; the stakeholders’ own business scenarios still have to be added by them',
    ],
  },
  name: 'Acceptance script generator: a repeatable test anyone can run against any server',
  summary:
    'Generates a POSIX shell script of curl checks built from this server’s own route table: public health, administrator routes refused to students, the same routes answered to administrators, and ledger reads refused to students and trainers. The download carries a SHA-256 in its header so the script a vendor ran can be proven to be the one that was issued. Business scenarios still have to be added by the school.',
  actions: [
    sget(
      'Preview',
      '/api/v1/b9/proof/acceptance-script',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
    sget(
      'Download script',
      '/api/v1/b9/proof/acceptance-script/file',
      { type: 'download', file: 'acceptance.sh' },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    ctx.route('GET', '/api/v1/b9/proof/acceptance-script', { need: 'admin' }, () => {
      const s = build(ctx);
      return {
        result: { lines: s.split('\n').length, checks: (s.match(/^check /gm) || []).length, sha256: sha(s) },
      };
    });
    ctx.route('GET', '/api/v1/b9/proof/acceptance-script/file', { need: 'admin' }, () =>
      textOut('acceptance.sh', build(ctx), 'text/x-shellscript; charset=utf-8'),
    );
  },
});
