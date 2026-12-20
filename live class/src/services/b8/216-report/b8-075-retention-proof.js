// B8-075: proof that deleted recordings were deleted on schedule: each disposal with its ledger event and one manifest hash.
import crypto from 'node:crypto';
import { rpt } from '../../../lib/b8.js';
export default rpt({
  id: 'retention-proof',
  code: 'B8-075',
  group: 'report8',
  order: 1505,
  who: ['admin'],
  need: { need: 'admin' },
  path: '/api/v1/b8/reports/retention-proof',
  name: 'Retention proof: recordings disposed, with ledger events and a manifest hash',
  summary:
    'Lists every recording disposal found in the ledger (type recording.disposed): when, which class, the SHA-256 the file had, the ledger sequence/hash of the event, and the days between the class end and the disposal against the class’s retention period. “late” means disposed more than 2 days after it was due. The manifest hash covers all rows.',
  cols: [
    { key: 'at', label: 'Disposed', fmt: 'time' },
    { key: 'title', label: 'Class' },
    { key: 'ageDays', label: 'Age (days)' },
    { key: 'retentionDays', label: 'Retention' },
    { key: 'onTime', label: 'On schedule' },
    { key: 'eventHash', label: 'Ledger hash' },
  ],
  run(ctx) {
    const rows = [];
    for (const e of ctx.audit.read().filter(e => e.type === 'recording.disposed')) {
      const s = ctx.db.t('sessions').get(e.sessionId),
        c = s && ctx.db.t('classes').get(s.classId);
      const ts = e.ts || e.at || e.createdAt;
      const age = s ? Math.round(((ts - (s.actualEnd || s.plannedEnd)) / 86400000) * 10) / 10 : null;
      const ret = c?.policy?.retentionDays ?? null;
      rows.push({
        at: ts,
        sessionId: e.sessionId,
        title: c?.title || '(deleted class)',
        ageDays: age,
        retentionDays: ret,
        onTime:
          age === null || ret === null
            ? 'unknown'
            : age >= ret && age - ret <= 2
              ? 'yes'
              : age < ret
                ? 'early'
                : 'late',
        eventHash: String(e.hash || '').slice(0, 16),
        fileSha: e.payload?.sha256 || null,
      });
    }
    const manifest = crypto.createHash('sha256').update(JSON.stringify(rows)).digest('hex');
    return {
      rows,
      manifestSha256: manifest,
      summary: `${rows.length} disposal(s); ${rows.filter(x => x.onTime === 'late').length} late.`,
    };
  },
});
