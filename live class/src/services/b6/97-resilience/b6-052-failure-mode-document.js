// B6-052: writes the failure-mode and recovery document from the live policy, probes, backups and drills, so it states what this deployment actually does.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, kv } from '../../../lib/b6.js';
export default svc({
  id: 'failure-mode-document',
  code: 'B6-052',
  group: 'resilience6',
  order: 678,
  who: ['admin', 'auditor'],
  name: 'Failure-mode document: generated from live policy, probes and drill results',
  closes: { 'LC-590': ['B', 'Failure modes and recovery steps generated from the running system'] },
  summary:
    'Produces Markdown listing each dependency, what happens when it fails, its state now, how to recover (backup, restore, retry commands), the last drill result and the objectives. Saved to docs/FAILURE_MODES.md in the data directory.',
  actions: [get('Generate', '/api/v1/b6/resilience/failure-modes', kv(), { auto: true })],
  init(ctx) {
    ctx.route(
      'GET',
      '/api/v1/b6/resilience/failure-modes',
      { need: 'any', roles: ['admin', 'auditor'] },
      () => {
        const g = ctx.criticalGate?.refresh().rows || [];
        const dr = ctx.db.t('b6_drills').all().slice(-1)[0];
        const l = [
          '# Failure modes and recovery',
          '',
          `Generated ${new Date().toISOString()} from the running system.`,
          '',
          '## Critical dependencies (fail closed)',
          '',
          '| Dependency | On failure | State now | Detail |',
          '|---|---|---|---|',
          ...g.map(x => `| ${x.dependency} | ${x.onFailure} | ${x.ok ? 'OK' : 'DOWN'} | ${x.detail || ''} |`),
          '',
          '## Degraded behaviour',
          '',
          '- Event-loop lag or heap pressure: analytics routes return 503 until calm for 10 s (B6-045).',
          '- Store write failure: recovery copy written under data/recovery, retry every 5 s, critical alert (B6-046).',
          '- Job worker death: job requeued after its lease; dead after 5 attempts (B6-049).',
          '- Critical dependency down for the configured time: live classes ended in order (B6-047).',
          '- Torn ledger tail after a crash: quarantined at start-up (B6-009).',
          '',
          '## Recovery steps',
          '',
          '1. `POST /api/v1/admin/backup` creates an encrypted backup; the restore drill (B6-050) verifies the newest one daily.',
          '2. `POST /api/v1/b6/resilience/restore` rolls the database back; the ledger is never rewritten (B6-051).',
          '3. Failed jobs: `GET /api/v1/admin/failed-jobs`, retry with `POST /api/v1/admin/jobs/:id/retry`.',
          '4. Ledger findings: `GET /api/v1/b6/ledger/residual-risks` and the rewrite detector (B6-005).',
          '',
          '## Last restore drill',
          '',
          dr
            ? `${new Date(dr.ts).toISOString()} — ${dr.ok ? 'passed' : 'FAILED: ' + dr.reason} in ${dr.ms} ms (${dr.file || 'no file'})`
            : 'No drill has run yet.',
        ].join('\n');
        const dir = path.join(ctx.cfg.dataDir, 'docs');
        fs.mkdirSync(dir, { recursive: true });
        const f = path.join(dir, 'FAILURE_MODES.md');
        fs.writeFileSync(f, l);
        return { file: f, bytes: l.length, markdown: l };
      },
    );
  },
});
