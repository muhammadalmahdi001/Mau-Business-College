// B9-081: Node version, platform, uptime, memory, CPU count and free disk space of the data directory.
import fs from 'node:fs';
import os from 'node:os';
import { rpt, round } from '../../../lib/b9.js';
export default rpt({
  id: 'runtime-fingerprint',
  code: 'B9-081',
  group: 'ops9',
  order: 2081,
  who: ['admin'],
  path: '/api/v1/b9/ops/runtime',
  name: 'Runtime fingerprint: what this server is running on right now',
  summary:
    'One snapshot for support: Node version, operating system, process uptime, resident and heap memory, CPUs, load average and free space on the data disk. Pasted into a support request it removes the first three questions.',
  render: { type: 'kv', path: 'result' },
  run(ctx) {
    const m = process.memoryUsage();
    let free = null,
      total = null;
    try {
      const s = fs.statfsSync(ctx.cfg.dataDir);
      free = round((s.bavail * s.bsize) / 1073741824, 2);
      total = round((s.blocks * s.bsize) / 1073741824, 2);
    } catch {}
    return {
      result: {
        node: process.version,
        platform: `${os.platform()} ${os.release()} ${os.arch()}`,
        uptimeMin: round(process.uptime() / 60, 1),
        rssMb: round(m.rss / 1048576, 1),
        heapUsedMb: round(m.heapUsed / 1048576, 1),
        cpus: os.cpus().length,
        load1: round(os.loadavg()[0], 2),
        dataDiskFreeGb: free,
        dataDiskTotalGb: total,
        pid: process.pid,
        env: ctx.cfg.env,
      },
    };
  },
});
