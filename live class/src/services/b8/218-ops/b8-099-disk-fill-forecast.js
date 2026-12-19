// B8-099: samples the size of the data folder hourly and forecasts how many days until the disk is full.
import fs from 'node:fs';
import path from 'node:path';
import { multi, sget, b8t, round } from '../../../lib/b8.js';
export const dirSize = d => {
  let n = 0;
  try {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) n += dirSize(p);
      else
        try {
          n += fs.statSync(p).size;
        } catch {}
    }
  } catch {}
  return n;
};
export const forecast = (samples, freeBytes) => {
  const s = samples.slice(-400);
  if (s.length < 3 || s[s.length - 1].ts - s[0].ts < 3600000) return { enough: false };
  const n = s.length,
    mx = s.reduce((a, x) => a + x.ts, 0) / n,
    my = s.reduce((a, x) => a + x.bytes, 0) / n;
  let num = 0,
    den = 0;
  for (const x of s) {
    num += (x.ts - mx) * (x.bytes - my);
    den += (x.ts - mx) ** 2;
  }
  const perMs = den ? num / den : 0;
  const perDay = perMs * 86400000;
  return {
    enough: true,
    growthMbPerDay: round(perDay / 1048576, 2),
    daysToFull: perDay > 0 && freeBytes != null ? round(freeBytes / perDay, 1) : null,
  };
};
export default multi({
  id: 'disk-fill-forecast',
  code: 'B8-099',
  group: 'ops8',
  order: 1701,
  who: ['admin'],
  name: 'Disk-fill forecast: days until the data disk is full, from measured growth',
  summary:
    'Once an hour the data folder’s total size is stored. A straight line through the last 400 samples gives growth in MB per day; free space on the disk divided by that growth is the forecast in days. Fewer than 3 samples or less than an hour of history gives no forecast. An alert is raised when the forecast is under 14 days. (The disk-space guard acts on the current level; this looks ahead.)',
  actions: [
    sget(
      'Forecast',
      '/api/v1/b8/ops/disk-forecast',
      { type: 'kv', path: 'result' },
      { auto: true, who: ['admin'] },
    ),
  ],
  routes(ctx) {
    const S = b8t(ctx)('disk_samples');
    const free = () => {
      try {
        const f = fs.statfsSync(ctx.cfg.dataDir);
        return f.bavail * f.bsize;
      } catch {
        return null;
      }
    };
    const sample = () => {
      S.insert({ ts: Date.now(), bytes: dirSize(ctx.cfg.dataDir) });
      for (const x of S.all().slice(0, -2000)) S.remove(x.id);
    };
    ctx.kit.every(
      'disk-fill-forecast',
      3600000,
      async () => {
        sample();
        const f = forecast(S.all(), free());
        if (f.enough && f.daysToFull !== null && f.daysToFull < 14)
          ctx.kit.alert({
            kind: 'ops.disk_fill',
            key: 'b8disk:' + Math.floor(f.daysToFull),
            severity: f.daysToFull < 3 ? 'high' : 'warn',
            text: `At the current growth the data disk fills in about ${f.daysToFull} days.`,
            ttlMs: 12 * 3600000,
          });
        return f;
      },
      { title: 'Disk-fill forecast' },
    );
    ctx.route('GET', '/api/v1/b8/ops/disk-forecast', { need: 'admin' }, () => {
      if (!S.count()) sample();
      const fr = free();
      return {
        result: {
          samples: S.count(),
          dataMb: round(S.all().slice(-1)[0].bytes / 1048576, 2),
          freeGb: fr == null ? null : round(fr / 1073741824, 2),
          ...forecast(S.all(), fr),
        },
      };
    });
  },
});
