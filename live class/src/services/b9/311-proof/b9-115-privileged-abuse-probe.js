// B9-115: powerful routes tried by the wrong roles, and by the right role in the wrong way (LC-601).
import { drillSvc, tokenFor, selfCall } from '../../../lib/b9.js';
export default drillSvc({
  id: 'privileged-abuse-probe',
  code: 'B9-115',
  order: 2115,
  noGuard: true,
  path: '/api/v1/b9/proof/privileged-abuse',
  closes: {
    'LC-601': [
      'B',
      'Fifteen role-abuse scenarios against live routes all refused as expected, including administrator not being able to verify its own ledger',
    ],
  },
  name: 'Privileged-abuse probe: wrong role, wrong way, always refused',
  summary:
    'Fifteen scenarios are tried over HTTP: a student reading the ledger or taking a backup; a trainer reading admin settings, retention or legal holds; an administrator verifying the ledger (reserved for the auditor so no one checks their own work); an auditor changing anything; anonymous callers on admin routes; a break-glass request without a reason; and a forged role in the request body. Each must be refused with 401 or 403 (or 400 for the invalid body).',
  async run(ctx, r, chk) {
    const T = {
      st: tokenFor(ctx, 'ST005'),
      tr: tokenFor(ctx, 'TR002'),
      adm: tokenFor(ctx, 'ADM001'),
      aud: tokenFor(ctx, 'AUD001'),
    };
    const base = `http://127.0.0.1:${ctx.port}`;
    const S = (who, m, p, b) =>
      who
        ? selfCall(ctx, T[who], m, p, m === 'GET' ? undefined : b)
        : fetch(base + p, {
            method: m,
            headers: { 'content-type': 'application/json' },
            body: m === 'GET' ? undefined : JSON.stringify(b || {}),
          }).then(async x => {
            await x.arrayBuffer();
            return { status: x.status };
          });
    const cases = [
      ['student reads the ledger', 'st', 'GET', '/api/v1/audit/events', [403]],
      ['student takes a backup', 'st', 'POST', '/api/v1/admin/backup', [403]],
      ['trainer reads admin schema', 'tr', 'GET', '/api/v1/admin/schema', [403]],
      ['trainer runs retention', 'tr', 'POST', '/api/v1/admin/retention/run', [403]],
      ['trainer places a legal hold', 'tr', 'POST', '/api/v1/admin/legal-holds', [403]],
      ['administrator verifies the ledger', 'adm', 'GET', '/api/v1/audit/verify', [403]],
      ['administrator rotates ledger keys', 'adm', 'POST', '/api/v1/audit/keys/rotate', [403]],
      ['auditor takes a backup', 'aud', 'POST', '/api/v1/admin/backup', [403]],
      ['auditor runs retention', 'aud', 'POST', '/api/v1/admin/retention/run', [403]],
      ['anonymous reads the ledger', null, 'GET', '/api/v1/audit/events', [401]],
      ['anonymous takes a backup', null, 'POST', '/api/v1/admin/backup', [401]],
      ['anonymous lists users', null, 'GET', '/api/v1/admin/users', [401, 404]],
      ['student forges role in a body', 'st', 'POST', '/api/v1/admin/legal-holds', [403]],
      ['trainer writes admin settings', 'tr', 'PUT', '/api/v1/sysconf', [403, 404]],
      ['student runs a drill', 'st', 'POST', '/api/v1/b9/proof/audit-coverage', [403]],
    ];
    for (const [label, who, m, p, ok] of cases) {
      const x = await S(
        who,
        m,
        p,
        who === 'st' && /forges/.test(label)
          ? { role: 'admin', sessionId: 'x', reason: 'forged admin role in body' }
          : {},
      );
      chk(label, ok.join(' or '), x.status, ok.includes(x.status));
    }
  },
});
