// B6-005: compares the ledger with the witness chain and the signed checkpoints; any difference means history was rewritten, truncated or deleted.
import { autoSvc, sha } from '../../../lib/b6.js';
const check = ctx => {
  const led = new Map(ctx.audit.read().map(e => [e.seq, e.hash]));
  const w = ctx.witness.read();
  const f = [];
  let prev = '0'.repeat(64);
  for (const x of w) {
    if (sha(prev + ':' + x.seq + ':' + x.hash) !== x.w) f.push({ kind: 'witness_chain_broken', seq: x.seq });
    prev = x.w;
    if (!led.has(x.seq)) f.push({ kind: 'event_missing_from_ledger', seq: x.seq });
    else if (led.get(x.seq) !== x.hash) f.push({ kind: 'ledger_hash_differs_from_witness', seq: x.seq });
  }
  for (const c of ctx.checkpoints.read()) {
    if (led.has(c.seq) && led.get(c.seq) !== c.hash)
      f.push({ kind: 'ledger_hash_differs_from_checkpoint', seq: c.seq });
    if (!led.has(c.seq)) f.push({ kind: 'checkpoint_beyond_ledger', seq: c.seq });
  }
  return {
    ledgerEvents: led.size,
    witnessEntries: w.length,
    checkpoints: ctx.checkpoints.read().length,
    findings: f.slice(0, 200),
    ok: !f.length,
  };
};
export default autoSvc({
  id: 'chain-rewrite-detector',
  code: 'B6-005',
  group: 'ledger6',
  order: 604,
  name: 'Whole-chain rewrite detector: ledger vs witness chain vs signed checkpoints',
  closes: { 'LC-322': ['P', 'Rewrite detection documented by live checks (see B6-010)'] },
  st: 'P',
  limit:
    'Detects a rewrite of one or two of the three records. If all three are rewritten consistently (and the signing key is stolen) it cannot tell.',
  summary:
    'Every ten minutes the ledger is compared with the witness chain and the signed checkpoints. A hash that differs, an event missing from the ledger or a broken witness chain raises a critical alert.',
  def: {},
  everyMs: 600000,
  rows: 'rows',
  cols: [
    { key: 'kind', label: 'Finding' },
    { key: 'seq', label: 'Sequence' },
  ],
  run(ctx) {
    const r = check(ctx);
    if (!r.ok)
      ctx.kit.alert({
        kind: 'ledger.rewrite_suspected',
        severity: 'critical',
        text: `${r.findings.length} differences between the ledger, the witness chain and the checkpoints (first: ${r.findings[0].kind} at ${r.findings[0].seq}).`,
        audience: 'admins',
        key: 'b6:rewrite',
        ttlMs: 3600000,
      });
    return { ok: r.ok, findings: r.findings.length };
  },
  extra: ctx => {
    const r = check(ctx);
    return {
      rows: r.findings,
      summary: {
        ok: r.ok,
        ledgerEvents: r.ledgerEvents,
        witnessEntries: r.witnessEntries,
        checkpoints: r.checkpoints,
      },
    };
  },
});
