// B6-006: records every system failure that touches evidence (ledger write error, failed verification, failed disk check) in its own file, outside the ledger it protects.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'integrity-failure-log',
  code: 'B6-006',
  group: 'ledger6',
  order: 605,
  who: ['admin', 'auditor'],
  name: 'Integrity-failure log: failures that touch evidence, kept outside the ledger',
  closes: {
    'LC-293': ['B', 'Ledger write errors, failed verifications and rewrite findings are logged separately'],
  },
  summary:
    'Wraps the ledger writer: if a write throws, the error, the event type and the time are written to a separate file before the error is re-thrown (the request still fails closed). Failed verifications and chain-rewrite alerts are added from their events.',
  actions: [
    get(
      'Recent failures',
      '/api/v1/b6/ledger/integrity-failures',
      tbl('rows', 'ts|When|time', 'kind|Kind', 'detail|Detail'),
      { auto: true },
    ),
  ],
  init(ctx) {
    const file = path.join(ctx.cfg.dataDir, 'integrity-failures.jsonl');
    const put = (kind, detail) => {
      try {
        fs.appendFileSync(file, JSON.stringify({ ts: Date.now(), kind, detail }) + '\n', { mode: 0o600 });
      } catch {}
    };
    const orig = ctx.audit.append.bind(ctx.audit);
    ctx.audit.append = e => {
      try {
        return orig(e);
      } catch (err) {
        put('ledger_write_failed', { type: e?.type, error: String(err.message) });
        ctx.bus.emit('b6.integrity.failure', { kind: 'ledger_write_failed' });
        throw err;
      }
    };
    ctx.bus.on('smart.alert', a => {
      if (a.kind === 'ledger.rewrite_suspected') put('rewrite_suspected', a.text);
    });
    ctx.bus.on('audit.verify.failed', x => put('verify_failed', x));
    ctx.integrityFailures = {
      put,
      read: () =>
        fs.existsSync(file)
          ? fs
              .readFileSync(file, 'utf8')
              .split('\n')
              .filter(Boolean)
              .map(l => JSON.parse(l))
          : [],
    };
    ctx.route(
      'GET',
      '/api/v1/b6/ledger/integrity-failures',
      { need: 'any', roles: ['admin', 'auditor'] },
      () => {
        const rows = ctx.integrityFailures
          .read()
          .slice(-200)
          .reverse()
          .map(x => ({ ...x, detail: JSON.stringify(x.detail).slice(0, 200) }));
        return { rows, total: rows.length };
      },
    );
  },
});
