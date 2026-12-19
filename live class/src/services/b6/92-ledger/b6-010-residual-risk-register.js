// B6-010: for every evidence-protection mechanism, states what it stops, what it cannot stop and what this deployment actually has, measured live.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, tbl } from '../../../lib/b6.js';
export default svc({
  id: 'residual-risk-register',
  code: 'B6-010',
  group: 'ledger6',
  order: 608,
  who: ['admin', 'auditor'],
  name: 'Residual-risk register: limits of each immutability mechanism, measured on this deployment',
  closes: { 'LC-322': ['B', 'Residual tampering risk per mechanism, generated from live checks'] },
  summary:
    'One row per mechanism (hash chain, signed checkpoints, witness chain, anchor mirror, file mode, append-only flag, backups, TLS). “Evidence” is read from the running system, so the register cannot drift from the code.',
  actions: [
    get(
      'Register',
      '/api/v1/b6/ledger/residual-risks',
      tbl(
        'rows',
        'mechanism|Mechanism',
        'stops|Stops',
        'residual|Still possible',
        'evidence|Measured here',
        'state|State',
      ),
      { auto: true },
    ),
  ],
  init(ctx) {
    const mode = f => (fs.existsSync(f) ? (fs.statSync(f).mode & 0o777).toString(8) : null);
    ctx.route('GET', '/api/v1/b6/ledger/residual-risks', { need: 'any', roles: ['admin', 'auditor'] }, () => {
      const lm = mode(ctx.audit.file);
      const mirrorDir = ctx.kit.cfg('anchor-mirror', {}).get().mirrorDir;
      const wSep = !!process.env.LC_WITNESS_DIR;
      const anchorSep = !!process.env.LC_ANCHOR_DIR;
      const bk = path.join(ctx.cfg.dataDir, 'backups');
      const nb = fs.existsSync(bk) ? fs.readdirSync(bk).filter(f => f.endsWith('.enc')).length : 0;
      const R = (mechanism, stops, residual, evidence, ok) => ({
        mechanism,
        stops,
        residual,
        evidence,
        state: ok ? 'in place' : 'gap',
      });
      const rows = [
        R(
          'SHA-256 hash chain',
          'Editing or deleting one event',
          'Rewriting the whole file and recomputing every hash',
          `${ctx.audit.tip().seq} events chained`,
          true,
        ),
        R(
          'Ed25519 signed checkpoints',
          'Rewriting history without the signing key',
          'Anyone holding the private key file can sign a rewritten history',
          `${ctx.checkpoints.read().length} checkpoints; keys in ${path.relative(ctx.cfg.dataDir, path.join(ctx.cfg.dataDir, 'keys'))}`,
          true,
        ),
        R(
          'Witness chain (B6-004)',
          'Rewriting only the ledger file',
          'Rewriting both files',
          ctx.witness ? `${ctx.witness.tip().seq} entries; separate path configured: ${wSep}` : 'not loaded',
          !!ctx.witness && wSep,
        ),
        R(
          'Anchor copy of checkpoints',
          'Rewriting the local checkpoint file',
          'Same-host anchors fall with the host',
          `LC_ANCHOR_DIR set: ${anchorSep}; mirror directory set: ${!!mirrorDir}`,
          anchorSep || !!mirrorDir,
        ),
        R(
          'Owner-only file mode (B6-002)',
          'Other accounts on the host reading or editing evidence',
          'The app account and root',
          `ledger mode ${lm}`,
          lm && (parseInt(lm, 8) & 0o077) === 0,
        ),
        R(
          'Append-only attribute (B6-003)',
          'The app account truncating or rewriting the ledger',
          'Root removing the flag',
          'Run GET /api/v1/b6/ledger/append-only on the host to read it',
          false,
        ),
        R(
          'Encrypted backups',
          'Reading evidence from a stolen backup',
          'Key kept next to the backup (derived from the token secret unless LC_BACKUP_KEY is set)',
          `${nb} backups; LC_BACKUP_KEY set: ${!!process.env.LC_BACKUP_KEY}`,
          !!process.env.LC_BACKUP_KEY,
        ),
        R(
          'Transport security',
          'Reading API traffic on the network',
          'This server speaks plain HTTP unless TLS is terminated in front of it or B6-040 is enabled',
          `LC_ENV=${ctx.cfg.env}; own TLS: ${!!(process.env.LC_TLS_CERT && process.env.LC_TLS_KEY)}`,
          !!(process.env.LC_TLS_CERT && process.env.LC_TLS_KEY),
        ),
      ];
      return { rows, gaps: rows.filter(x => x.state === 'gap').length, generatedAt: Date.now() };
    });
  },
});
