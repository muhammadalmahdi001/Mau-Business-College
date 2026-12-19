// B11-078: data migrations can be undone: each run keeps a snapshot first, steps may carry a “down”, and a snapshot can be restored at the next start (LC-553).
import fs from 'node:fs';
import path from 'node:path';
import { multi, sget, act } from '../../../lib/b11.js';
export default multi({
  id: 'migration-rollback',
  code: 'B11-078',
  group: 'storage11',
  order: 4178,
  who: ['admin'],
  st: 'B',
  limit:
    'Only step 2 has a down step; for every other change use the snapshot taken before the migration. Restoring a snapshot loses everything written after it.',
  closes: {
    'LC-553': [
      'B',
      'Migrations keep a snapshot of the data file before they run; the last step can be undone in place when it has a down step, and any snapshot can be restored at the next start (the current file is kept aside)',
    ],
  },
  name: 'Migration rollback: pre-migration snapshots, down steps, restore on next start',
  summary:
    'Before any pending migration runs, a copy of the data file is kept. The administrator can undo the last step immediately (when the step knows how), or schedule the restore of a snapshot, which is applied the next time the system starts; the file being replaced is kept beside it, so even a restore can be undone.',
  actions: [
    sget(
      'Migrations',
      '/api/v1/b11/migrations',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
    act(
      'down',
      'Undo the last migration step',
      'POST',
      '/api/v1/b11/migrations/undo-last',
      { type: 'kv', path: 'result' },
      { who: ['admin'], confirm: 'Undo the last migration step?' },
    ),
    act(
      'restore',
      'Restore a snapshot at next start',
      'POST',
      '/api/v1/b11/migrations/restore',
      { type: 'kv', path: 'result' },
      {
        who: ['admin'],
        confirm: 'Replace all data with this snapshot at the next start? Anything written since is lost.',
        fields: [{ name: 'snapshot', label: 'Snapshot file name' }],
      },
    ),
  ],
  routes(ctx) {
    const dir = () => path.join(ctx.cfg.dataDir, 'migrations');
    const snaps = () =>
      fs.existsSync(dir())
        ? fs
            .readdirSync(dir())
            .filter(f => /^pre-v\d+-\d+\.json$/.test(f))
            .sort()
            .map(f => ({
              name: f,
              bytes: fs.statSync(path.join(dir(), f)).size,
              at: fs.statSync(path.join(dir(), f)).mtimeMs,
            }))
        : [];
    ctx.route('GET', '/api/v1/b11/migrations', { need: 'admin' }, () => {
      const m = ctx.migrations;
      return {
        result: {
          version: m.row.v.version,
          steps: m.steps.map(s => ({
            v: s.v,
            name: s.name,
            reversible: typeof s.down === 'function',
            applied: s.v <= m.row.v.version,
          })),
          history: m.row.v.history,
          snapshots: snaps(),
          restorePending: fs.existsSync(path.join(ctx.cfg.dataDir, 'ROLLBACK_PENDING')),
        },
      };
    });
    ctx.route('POST', '/api/v1/b11/migrations/undo-last', { need: 'admin' }, r => {
      const m = ctx.migrations;
      const step = [...m.steps].reverse().find(s => s.v <= m.row.v.version);
      if (!step || step.v <= 1) throw new ctx.HttpError(409, 'nothing_to_undo');
      if (typeof step.down !== 'function')
        throw new ctx.HttpError(409, 'step_not_reversible', {
          step: step.name,
          hint: 'Restore the snapshot taken before it.',
        });
      step.down(ctx);
      m.row.v.version = step.v - 1;
      m.row.v.history.push({ v: step.v - 1, name: 'undo ' + step.name, at: Date.now() });
      ctx.db.t('kv').update('schema', { v: m.row.v });
      ctx.log.audit(r, 'migration.undone', { step: step.name });
      return {
        result: {
          undone: step.name,
          version: m.row.v.version,
          note: 'It will run again at the next start unless the code is rolled back too.',
        },
      };
    });
    ctx.route('POST', '/api/v1/b11/migrations/restore', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { snapshot: 'str:5..80' });
      if (!/^pre-v\d+-\d+\.json$/.test(b.snapshot) || !snaps().some(s => s.name === b.snapshot))
        throw new ctx.HttpError(404, 'snapshot_not_found');
      fs.writeFileSync(
        path.join(ctx.cfg.dataDir, 'ROLLBACK_PENDING'),
        JSON.stringify({ snapshot: b.snapshot, by: r.user.id, at: Date.now() }),
      );
      ctx.log.audit(r, 'migration.restore_scheduled', { snapshot: b.snapshot });
      return {
        result: {
          scheduled: b.snapshot,
          note: 'Restart the system to apply. The current data file is kept as db.json.before-rollback-<time>.',
        },
      };
    });
  },
});
