// B11-074: evidence files are sealed automatically at start and every hour: the ledger is made append-only, the anchor and witness files too, and the result is verified and alerted (LC-302, LC-308).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { multi, sget, act } from '../../../lib/b11.js';
export function flagsOf(file, lsattr = 'lsattr') {
  const l = spawnSync(lsattr, ['-d', file], { encoding: 'utf8' });
  if (l.error || l.status !== 0) return null;
  return (l.stdout || '').split(' ')[0];
}
export function sealAppendOnly(file, { chattr = 'chattr', lsattr = 'lsattr' } = {}) {
  const r = spawnSync(chattr, ['+a', file]);
  const fl = flagsOf(file, lsattr);
  return {
    file,
    applied: !r.error && r.status === 0,
    verified: !!fl && fl.includes('a'),
    flags: fl,
    error: r.error
      ? 'chattr not available'
      : r.status !== 0
        ? 'refused (needs root or CAP_LINUX_IMMUTABLE)'
        : null,
  };
}
export default multi({
  id: 'evidence-sealer',
  code: 'B11-074',
  group: 'storage11',
  order: 4174,
  who: ['admin', 'auditor'],
  st: 'K',
  limit:
    'NEEDS ROOT: start the system with LC_SEAL_EVIDENCE=1 as a user with CAP_LINUX_IMMUTABLE, press “Seal evidence now”, then try “echo x > data/ledger/ledger.jsonl” as the application account (must fail) while normal ledger appends still work.',
  closes: {
    'LC-302': [
      'K',
      'Evidence files (ledger, anchor checkpoints, witness chain) are sealed append-only automatically and the flag is verified with lsattr; needs root on a real host',
    ],
    'LC-308': [
      'K',
      'The append-only attribute is applied and verified on a schedule with an alert when it is missing; needs root on a real host',
    ],
  },
  name: 'Automatic append-only sealing of ledger, anchor and witness files',
  summary:
    'At start and then every hour (when switched on) sets the append-only attribute on the ledger, the checkpoint file and the witness chain, reads the attribute back to prove it is set, and raises an alert for any file where it is not. Appending keeps working; rewriting or truncating does not.',
  actions: [
    sget(
      'Seal status',
      '/api/v1/b11/ledger/seal',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'file', label: 'File' },
          { key: 'flags', label: 'Flags' },
          { key: 'verified', label: 'Append-only' },
          { key: 'error', label: 'Problem' },
        ],
      },
      { auto: true, who: ['admin', 'auditor'] },
    ),
    act(
      'seal',
      'Seal evidence now',
      'POST',
      '/api/v1/b11/ledger/seal',
      {
        type: 'table',
        rows: 'result.rows',
        cols: [
          { key: 'file', label: 'File' },
          { key: 'verified', label: 'Append-only' },
          { key: 'error', label: 'Problem' },
        ],
      },
      { who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const files = () =>
      [
        path.join(ctx.cfg.dataDir, 'ledger', 'ledger.jsonl'),
        path.join(process.env.LC_ANCHOR_DIR || path.join(ctx.cfg.dataDir, 'anchor'), 'checkpoints.jsonl'),
        path.join(process.env.LC_WITNESS_DIR || path.join(ctx.cfg.dataDir, 'witness'), 'witness.jsonl'),
      ].filter(f => fs.existsSync(f));
    const status = () =>
      files().map(f => {
        const fl = flagsOf(f);
        return {
          file: f,
          flags: fl,
          verified: !!fl && fl.includes('a'),
          error: fl === null ? 'lsattr not available' : null,
        };
      });
    const seal = () => {
      const rows = files().map(f => sealAppendOnly(f));
      const bad = rows.filter(x => !x.verified);
      if (bad.length)
        ctx.kit.alert({
          kind: 'ledger.not_sealed',
          key: 'seal',
          severity: 'critical',
          text: bad.length + ' evidence file(s) are not append-only: ' + (bad[0].error || 'flag missing'),
          ttlMs: 7200000,
        });
      return rows;
    };
    if (process.env.LC_SEAL_EVIDENCE === '1') {
      setTimeout(seal, 3000).unref?.();
      ctx.kit.every('b11-evidence-seal', 3600000, async () => ({ files: seal().length }), {
        title: 'Evidence sealing',
      });
    }
    ctx.route('GET', '/api/v1/b11/ledger/seal', { need: 'any', roles: ['admin', 'auditor'] }, () => ({
      result: { rows: status() },
    }));
    ctx.route('POST', '/api/v1/b11/ledger/seal', { need: 'admin' }, r => {
      const rows = seal();
      ctx.log.audit(r, 'ledger.seal', { verified: rows.filter(x => x.verified).length, total: rows.length });
      return { result: { rows } };
    });
  },
});
