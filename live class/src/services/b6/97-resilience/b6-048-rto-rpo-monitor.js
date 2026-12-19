// B6-048: computes the recovery point (age of the newest backup) and a recovery time estimate (last restore drill) and compares them with objectives you set.
import fs from 'node:fs';
import path from 'node:path';
import { autoSvc } from '../../../lib/b6.js';
const calc = (ctx, c) => {
  const bd = path.join(ctx.cfg.dataDir, 'backups');
  const fs_ = fs.existsSync(bd)
    ? fs
        .readdirSync(bd)
        .filter(f => f.endsWith('.enc'))
        .map(f => fs.statSync(path.join(bd, f)).mtimeMs)
    : [];
  const last = fs_.length ? Math.max(...fs_) : null;
  const rpoMin = last ? Math.round((Date.now() - last) / 60000) : null;
  const drill = ctx.db
    .t('b6_drills')
    .all()
    .filter(d => d.ok)
    .slice(-1)[0];
  const rtoMin = drill ? Math.max(1, Math.round((drill.ms / 60000) * 10) / 10) : null;
  return {
    backups: fs_.length,
    rpoMin,
    rtoMin,
    rpoOk: rpoMin !== null && rpoMin <= c.rpoMin,
    rtoOk: rtoMin !== null && rtoMin <= c.rtoMin,
    lastDrillAt: drill?.ts || null,
  };
};
export default autoSvc({
  id: 'rto-rpo-monitor',
  code: 'B6-048',
  group: 'resilience6',
  order: 674,
  name: 'RTO/RPO monitor: recovery objectives measured against the real backups and drills',
  closes: { 'LC-586': ['B', 'Objectives are set, measured and alerted'] },
  summary:
    'Recovery point = minutes since the newest encrypted backup. Recovery time = duration of the last successful restore drill (B6-050). Both are compared with the objectives below; a miss alerts the administrators.',
  def: { rpoMin: 1440, rtoMin: 30 },
  labels: { rpoMin: 'RPO objective (minutes)', rtoMin: 'RTO objective (minutes)' },
  ranges: { rpoMin: '5..100000', rtoMin: '1..10000' },
  everyMs: 3600000,
  rows: 'rows',
  cols: [
    { key: 'label', label: 'Measure' },
    { key: 'value', label: 'Value' },
  ],
  run(ctx, c) {
    const m = calc(ctx, c);
    if (!m.rpoOk || !m.rtoOk)
      ctx.kit.alert({
        kind: 'recovery.objective_missed',
        severity: 'warning',
        text: `Recovery objectives not met: backup age ${m.rpoMin ?? 'none'} min (limit ${c.rpoMin}), restore time ${m.rtoMin ?? 'never drilled'} min (limit ${c.rtoMin}).`,
        audience: 'admins',
        key: 'b6:rto',
        ttlMs: 864e5,
      });
    return m;
  },
  extra: (ctx, c) => {
    const m = calc(ctx, c);
    return {
      rows: [
        { label: 'Backups on disk', value: m.backups },
        { label: 'Backup age (min)', value: m.rpoMin ?? 'none' },
        { label: 'RPO met', value: m.rpoOk },
        { label: 'Last restore drill (min)', value: m.rtoMin ?? 'never' },
        { label: 'RTO met', value: m.rtoOk },
      ],
    };
  },
});
