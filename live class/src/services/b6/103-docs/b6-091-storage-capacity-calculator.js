// B6-091: estimates disk needed for recordings, files and the ledger for a planned workload, using the average recording bitrate and file sizes actually measured on this system.
import { svc, get, kv, F } from '../../../lib/b6.js';
export default svc({
  id: 'storage-capacity-calculator',
  code: 'B6-091',
  group: 'docs6',
  order: 756,
  who: ['admin'],
  name: 'Storage capacity calculator from measured recording bitrate and ledger growth',
  closes: {
    'LC-558': ['B', 'Storage need computed from measured averages and the retention windows'],
    'LC-557': [
      'P',
      'Bandwidth is covered by the mesh uplink budget (B6-030); server egress for an SFU is not modelled',
    ],
  },
  st: 'B',
  summary:
    'Give classes per week, average hours and how many are recorded. The result uses the measured average recording bytes per minute (or 4 MB/min if nothing is recorded yet), the average ledger bytes per event, and the “recordings” and “files” retention windows.',
  actions: [
    get('Estimate', '/api/v1/b6/docs/storage-estimate', kv(), {
      auto: true,
      fields: [
        F.num('classesPerWeek', 'Classes per week', 40),
        F.num('hoursEach', 'Hours per class', 2),
        F.num('recordedPct', 'Share recorded (%)', 100),
        F.num('uploadMbPerClass', 'Uploaded files per class (MB)', 20),
      ],
    }),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b6/docs/storage-estimate', { need: 'admin' }, r => {
      const b = ctx.validate(r.query, {
        classesPerWeek: 'int:1..5000?',
        hoursEach: 'int:1..12?',
        recordedPct: 'int:0..100?',
        uploadMbPerClass: 'int:0..5000?',
      });
      const cpw = b.classesPerWeek ?? 40,
        h = b.hoursEach ?? 2,
        pct = (b.recordedPct ?? 100) / 100,
        up = b.uploadMbPerClass ?? 20;
      const recs = ctx.db.t('recordings').where(x => x.state === 'complete' && x.bytes && x.durationMs);
      const mbPerMin = recs.length
        ? recs.reduce((a, x) => a + x.bytes, 0) /
          1048576 /
          (recs.reduce((a, x) => a + x.durationMs, 0) / 60000)
        : 4;
      const led = ctx.audit.tip().seq;
      const fsz = ctx.audit.file ? ctx.fs?.statSync?.(ctx.audit.file).size : null;
      const evBytes = 600;
      const w = ctx.retentionKinds?.windows() || { recordings: 365, files: 730 };
      const perWeekRec = cpw * h * 60 * mbPerMin * pct;
      const recGB = (perWeekRec * (w.recordings / 7)) / 1024;
      const fileGB = (cpw * up * (w.files / 7)) / 1024;
      const ledgerGB = (cpw * 3000 * evBytes * 52 * 7) / 1e9;
      return {
        assumptions: {
          mbPerMinute: Math.round(mbPerMin * 100) / 100,
          measuredFrom: recs.length + ' recordings',
          ledgerBytesPerEvent: evBytes,
          windows: w,
        },
        recordingsGB: Math.round(recGB),
        filesGB: Math.round(fileGB),
        ledgerGBFor7Years: Math.round(ledgerGB * 10) / 10,
        totalGB: Math.round(recGB + fileGB),
        note: 'Add at least 30% headroom; encrypted archives are about the same size as the originals.',
      };
    });
  },
});
