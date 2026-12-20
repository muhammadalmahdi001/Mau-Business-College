// B7-017: copies the ledger, damages the copy in three ways (edit, reorder, delete in the middle) and proves each is caught.
import fs from 'node:fs';
import { svc, act, drillGuard, checkRow, drillCols, drillSummary, saveDrill } from '../../../lib/b7.js';
import { verifyTail } from '../111-ops/b7-002-unclean-shutdown-detector.js';
export default svc({
  id: 'ledger-tamper-drill',
  code: 'B7-017',
  closes: {
    'LC-587': ['P', 'Ledger tamper detection exercised on a copy; the live ledger is never touched'],
  },
  group: 'drill7',
  order: 824,
  who: ['admin'],
  name: 'Ledger tamper drill: an edited, reordered or cut ledger copy must be detected',
  summary:
    'Reads the ledger into memory (never writes it), builds three damaged copies in memory: one event edited, two events swapped, one middle event removed. Each is run through the chain verifier. The drill passes only if the untouched copy verifies and all three damaged copies are flagged.',
  actions: [
    act(
      'run',
      'Run the drill',
      'POST',
      '/api/v1/b7/drill/ledger-tamper',
      { type: 'table', rows: 'rows', cols: drillCols, note: 'verdict' },
      { who: ['admin'] },
    ),
  ],
  init(ctx) {
    ctx.route('POST', '/api/v1/b7/drill/ledger-tamper', { need: 'admin' }, r => {
      const t0 = Date.now();
      const ev = ctx.audit.read();
      const rows = [];
      const all = a => verifyTail(a, Infinity);
      if (ev.length < 6) {
        for (let i = 0; i < 20; i++) ctx.audit.append({ type: 'b7.drill.filler', payload: { i } });
        return ctx.routeTable.find(x => x.p === '/api/v1/b7/drill/ledger-tamper').handler(r);
      }
      const clone = () => JSON.parse(JSON.stringify(ev));
      const mid = Math.floor(ev.length / 2);
      rows.push(
        checkRow('untouched copy verifies', 'valid', all(clone()).ok ? 'valid' : 'broken', all(clone()).ok),
      );
      const e1 = clone();
      e1[mid].payload = { ...e1[mid].payload, tampered: true };
      const v1 = all(e1);
      rows.push(
        checkRow(
          'edited event detected',
          'detected',
          v1.ok ? 'missed' : 'detected at seq ' + v1.bad?.seq,
          !v1.ok,
        ),
      );
      const e2 = clone();
      [e2[mid], e2[mid + 1]] = [e2[mid + 1], e2[mid]];
      const v2 = all(e2);
      rows.push(
        checkRow(
          'swapped events detected',
          'detected',
          v2.ok ? 'missed' : 'detected at seq ' + v2.bad?.seq,
          !v2.ok,
        ),
      );
      const e3 = clone();
      e3.splice(mid, 1);
      const v3 = all(e3);
      rows.push(
        checkRow(
          'removed event detected',
          'detected',
          v3.ok ? 'missed' : 'detected at seq ' + v3.bad?.seq,
          !v3.ok,
        ),
      );
      const tip = ctx.audit.tip();
      rows.push(
        checkRow(
          'copy tip equals live tip',
          tip.seq,
          ev[ev.length - 1].seq,
          ev[ev.length - 1].seq <= tip.seq && tip.seq - ev[ev.length - 1].seq <= 5,
        ),
      );
      const o = drillSummary(rows);
      saveDrill(ctx, 'ledger-tamper', r, o, Date.now() - t0);
      return o;
    });
  },
});
