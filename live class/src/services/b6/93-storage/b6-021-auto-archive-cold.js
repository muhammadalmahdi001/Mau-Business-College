// B6-021: autonomous: cold recordings (older than the cold window, not viewed in 30 days, not held) are moved into the encrypted archive. Off until an admin turns it on.
import { autoSvc } from '../../../lib/b6.js';
export default autoSvc({
  id: 'auto-archive-cold',
  code: 'B6-021',
  group: 'storage6',
  order: 620,
  name: 'Cold-recording archiver: automatic move of cold recordings to the encrypted archive',
  closes: { 'LC-272': ['B', 'Recordings move hot → warm → cold → encrypted archive on a schedule'] },
  summary:
    'Disabled by default. When enabled it archives at most “batch” cold recordings per run through B6-016, keeping the original unless “remove original” is on. Every archive is hash-checked and written to the ledger.',
  def: { enabled: false, coldDays: 180, batch: 3, removeOriginal: false },
  labels: {
    enabled: 'Enabled',
    coldDays: 'Cold after (days)',
    batch: 'Max per run',
    removeOriginal: 'Delete the original after archiving',
  },
  ranges: { coldDays: '30..3650', batch: '1..50' },
  everyMs: 6 * 3600000,
  rows: 'rows',
  cols: [
    { key: 'id', label: 'Recording' },
    { key: 'ageDays', label: 'Age (days)' },
    { key: 'bytes', label: 'Bytes' },
  ],
  run(ctx, c) {
    if (!c.enabled) return { skipped: 'disabled' };
    if (!ctx.b6archive || !ctx.b6tier) return { skipped: 'archive_unavailable' };
    const cold = ctx
      .b6tier(30, c.coldDays)
      .cold.filter(x => !x.held)
      .slice(0, c.batch);
    let n = 0;
    for (const x of cold) {
      try {
        ctx.b6archive.archive(ctx.db.t('recordings').get(x.id), c.removeOriginal);
        ctx.kit.audit('b6.recording.archived', { auto: true, removed: c.removeOriginal }, { targetId: x.id });
        n++;
      } catch (e) {
        ctx.log.error('auto_archive_failed', { id: x.id, msg: e.message });
      }
    }
    return { archived: n };
  },
  extra: ctx => ({ rows: ctx.b6tier ? ctx.b6tier(30, 180).cold.slice(0, 50) : [] }),
});
