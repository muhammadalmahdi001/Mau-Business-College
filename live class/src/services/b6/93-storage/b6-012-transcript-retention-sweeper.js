// B6-012: autonomous: caption/transcript tracks whose class ended longer ago than the transcript window are removed (legal holds respected); the recording is untouched.
import { autoSvc } from '../../../lib/b6.js';
export default autoSvc({
  id: 'transcript-retention-sweeper',
  code: 'B6-012',
  group: 'storage6',
  order: 611,
  name: 'Transcript retention sweeper: caption tracks removed on their own window',
  closes: { 'LC-276': ['B', 'Transcripts retained and disposed separately from video'] },
  summary:
    'Uses the “transcripts” window of B6-011. A disposed track is replaced by a tombstone (language, cue count, time) so reports still show that it existed; every run is written to the ledger.',
  def: { batch: 100 },
  labels: { batch: 'Max tracks per run' },
  ranges: { batch: '1..2000' },
  everyMs: 6 * 3600000,
  rows: 'rows',
  cols: [
    { key: 'label', label: 'Measure' },
    { key: 'n', label: 'Count' },
  ],
  run(ctx, c) {
    const k = ctx.retentionKinds;
    if (!k) return { skipped: 'no_policy' };
    const w = k.windows().transcripts;
    let n = 0;
    for (const x of ctx.db.t('captions').all()) {
      if (n >= c.batch) break;
      if (x.disposed) continue;
      const sid = ctx.db.t('recordings').get(x.recordingId)?.sessionId;
      const e = k.endOf(sid);
      if (!e || Date.now() - e < w * 864e5 || k.held(sid)) continue;
      ctx.db
        .t('captions')
        .update(x.id, { cues: [], disposed: true, disposedAt: Date.now(), cueCountWas: x.cues?.length || 0 });
      n++;
    }
    if (n) ctx.kit.audit('b6.transcripts.disposed', { n, windowDays: w });
    return { disposed: n };
  },
  extra: ctx => ({
    rows: [
      { label: 'Tracks', n: ctx.db.t('captions').count() },
      { label: 'Already disposed', n: ctx.db.t('captions').count(x => x.disposed) },
    ],
  }),
});
