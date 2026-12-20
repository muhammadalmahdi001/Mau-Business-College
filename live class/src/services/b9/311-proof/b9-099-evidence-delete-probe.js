// B9-099: a trainer must not be able to delete, change or rewrite committed audit evidence (LC-468).
import { drillSvc, tokenFor, selfCall, sha } from '../../../lib/b9.js';
export default drillSvc({
  id: 'evidence-delete-probe',
  code: 'B9-099',
  order: 2099,
  path: '/api/v1/b9/proof/evidence-delete',
  noGuard: true,
  closes: {
    'LC-468': [
      'B',
      'Every state-changing route that mentions audit, ledger, evidence or checkpoint is called as a trainer and must be refused; the existing ledger prefix must be byte-identical afterwards',
    ],
  },
  name: 'Evidence-delete probe: a trainer cannot touch committed audit evidence',
  summary:
    'Finds every POST, PUT, PATCH and DELETE route whose path mentions audit, ledger, evidence, checkpoint or witness (read-only “verify” routes excluded, because checking evidence is allowed) and calls each as a trainer with dummy parameters. Every answer must be 401, 403, 404 or 405 (never success, never a server error). The hashes of all ledger events written before the probe are compared with the ledger afterwards: the old part must be unchanged.',
  async run(ctx, r, chk) {
    const tok = tokenFor(ctx, 'TR002');
    const before = ctx.audit.read();
    const sig = sha(before.map(e => e.hash).join(','));
    const routes = ctx.routeTable.filter(
      x =>
        x.method !== 'GET' && /audit|ledger|evidence|checkpoint|witness/i.test(x.p) && !/\/verify$/.test(x.p),
    );
    chk('evidence-related write routes found', '> 3', routes.length, routes.length > 3);
    for (const x of routes) {
      const p = x.p.replace(/:[a-zA-Z]+/g, 'x');
      const res = await selfCall(ctx, tok, x.method, p, x.method === 'DELETE' ? undefined : {});
      chk(
        `${x.method} ${x.p} as trainer`,
        '401, 403, 404 or 405',
        res.status,
        [401, 403, 404, 405].includes(res.status),
      );
    }
    const after = ctx.audit.read().slice(0, before.length);
    chk(
      'ledger prefix unchanged after the probe',
      sig.slice(0, 12),
      sha(after.map(e => e.hash).join(',')).slice(0, 12),
      sha(after.map(e => e.hash).join(',')) === sig,
    );
  },
});
