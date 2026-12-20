// B6-066: server log lines are also written as JSON to a file that rotates by size and keeps a fixed number of old files.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, kv } from '../../../lib/b6.js';
export default svc({
  id: 'rotating-log-sink',
  code: 'B6-066',
  group: 'observe6',
  order: 712,
  who: ['admin'],
  name: 'Rotating log sink: JSON log file with size-based rotation',
  closes: { 'LC-548': ['B', 'Structured logs persisted with rotation and retention count'] },
  summary:
    'Every log call is appended as one JSON line to logs/app.log in the data directory. At 5 MB the file is renamed app.log.1 (older ones shift up) and only the newest 5 are kept.',
  actions: [get('Log files', '/api/v1/b6/observe/logs', kv(), { auto: true })],
  init(ctx) {
    const dir = path.join(ctx.cfg.dataDir, 'logs');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const f = path.join(dir, 'app.log');
    const MAX = 5 * 1024 * 1024,
      KEEP = 5;
    const rotate = () => {
      for (let i = KEEP - 1; i >= 1; i--)
        if (fs.existsSync(`${f}.${i}`)) fs.renameSync(`${f}.${i}`, `${f}.${i + 1}`);
      fs.renameSync(f, f + '.1');
      if (fs.existsSync(`${f}.${KEEP + 1}`)) fs.rmSync(`${f}.${KEEP + 1}`);
    };
    for (const lvl of ['info', 'warn', 'error']) {
      const o = ctx.log[lvl]?.bind(ctx.log);
      if (!o) continue;
      ctx.log[lvl] = (msg, meta = {}) => {
        try {
          if (fs.existsSync(f) && fs.statSync(f).size > MAX) rotate();
          fs.appendFileSync(
            f,
            JSON.stringify({ ts: new Date().toISOString(), level: lvl, msg, ...meta }) + '\n',
            { mode: 0o600 },
          );
        } catch {}
        return o(msg, meta);
      };
    }
    ctx.route('GET', '/api/v1/b6/observe/logs', { need: 'admin' }, () => ({
      dir,
      files: fs.readdirSync(dir).map(n => ({ name: n, bytes: fs.statSync(path.join(dir, n)).size })),
      maxBytes: MAX,
      keep: KEEP,
    }));
  },
});
