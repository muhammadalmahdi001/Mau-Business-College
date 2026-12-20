// B8-112: time to write and fsync a small file in the data folder, sampled every 5 minutes; slow disks make every ledger write slow.
import fs from 'node:fs';
import path from 'node:path';
import { watched, b8t, round } from '../../../lib/b8.js';
export const pctile = (a, p) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
export const probe = dir => {
  const f = path.join(dir, '.b8-probe');
  const t0 = process.hrtime.bigint();
  const fd = fs.openSync(f, 'w');
  fs.writeSync(fd, Buffer.alloc(4096, 1));
  fs.fsyncSync(fd);
  fs.closeSync(fd);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  try {
    fs.rmSync(f);
  } catch {}
  return round(ms, 2);
};
export default watched({
  id: 'write-latency-probe',
  code: 'B8-112',
  group: 'ops8',
  order: 1714,
  everyMs: 300000,
  alert: 'ops.slow_disk',
  path: '/api/v1/b8/ops/write-latency',
  who: ['admin'],
  need: { need: 'admin' },
  name: 'Write-latency probe: how long a durable write takes on this disk',
  summary:
    'Every 5 minutes a 4 KB file is written and fsynced in the data folder and the time stored (last 288 samples = 24 h). The ledger fsyncs every event, so this time is a floor on every ledgered action. The 95th percentile above 250 ms over the last 12 samples is flagged as a slow disk. Run on demand it also takes a fresh sample.',
  cols: [
    { key: 'samples', label: 'Samples' },
    { key: 'lastMs', label: 'Last ms' },
    { key: 'p50', label: 'Median ms' },
    { key: 'p95', label: 'p95 ms (last 12)' },
  ],
  run(ctx, r) {
    const S = b8t(ctx)('write_ms');
    if (r.system || !S.count()) {
      S.insert({ ts: Date.now(), ms: probe(ctx.cfg.dataDir) });
      for (const x of S.all().slice(0, -288)) S.remove(x.id);
    }
    const all = S.all().map(x => x.ms),
      last12 = all.slice(-12),
      p95 = pctile(last12, 95);
    const row = { samples: all.length, lastMs: all[all.length - 1], p50: pctile(all, 50), p95 };
    return {
      rows: p95 !== null && last12.length >= 12 && p95 > 250 ? [row] : [],
      stats: row,
      summary: `Last ${row.lastMs} ms, median ${row.p50} ms, p95 ${row.p95} ms.`,
    };
  },
});
