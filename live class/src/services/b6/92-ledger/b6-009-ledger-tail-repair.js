// B6-009: at start-up, before the ledger is read, a half-written last line (power loss, kill -9) is moved to a quarantine file and the ledger is cut back to its last complete event.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, kv } from '../../../lib/b6.js';
export default svc({
  id: 'ledger-tail-repair',
  code: 'B6-009',
  group: 'ledger6',
  order: 0.5,
  who: ['admin', 'auditor'],
  name: 'Ledger tail repair: a torn last line is quarantined at start-up instead of stopping the service',
  closes: { 'LC-589': ['B', 'Torn ledger tail is quarantined, never discarded, and the repair is recorded'] },
  summary:
    'Only the final line can be torn by a crash. It is copied byte for byte to ledger/quarantine/ and the ledger is cut back to the last complete event, so the service starts and the hash chain stays valid. Nothing in the middle of the file is ever touched.',
  actions: [get('Last repair', '/api/v1/b6/ledger/tail-repair', kv(), { auto: true })],
  init(ctx) {
    const file = path.join(ctx.cfg.dataDir, 'ledger', 'ledger.jsonl');
    const res = { repaired: false, quarantined: null, bytes: 0 };
    if (fs.existsSync(file)) {
      const buf = fs.readFileSync(file);
      if (buf.length) {
        const cut = buf.lastIndexOf(10);
        const tailStart = cut + 1;
        const tail = buf.subarray(tailStart);
        let bad = false;
        if (tail.length) {
          try {
            JSON.parse(tail.toString('utf8'));
            const noNl = true;
            if (noNl) {
              fs.appendFileSync(file, '\n');
            }
          } catch {
            bad = true;
          }
        }
        if (bad) {
          const q = path.join(path.dirname(file), 'quarantine');
          fs.mkdirSync(q, { recursive: true });
          const qf = path.join(q, `tail-${Date.now()}.bin`);
          fs.writeFileSync(qf, tail, { mode: 0o600 });
          fs.truncateSync(file, tailStart);
          Object.assign(res, { repaired: true, quarantined: qf, bytes: tail.length });
        }
      }
    }
    ctx.tailRepair = res;
    if (res.repaired)
      setTimeout(() => {
        try {
          ctx.audit.append({
            type: 'b6.ledger.tail_repaired',
            actorId: 'system',
            payload: { bytes: res.bytes, file: path.basename(res.quarantined) },
          });
        } catch {}
      }, 50).unref();
    ctx.route(
      'GET',
      '/api/v1/b6/ledger/tail-repair',
      { need: 'any', roles: ['admin', 'auditor'] },
      () => res,
    );
  },
});
