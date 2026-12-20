// B7-010: searches the rotating JSON log files by level, time window and text, newest first.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, tbl, F } from '../../../lib/b7.js';
export default svc({
  id: 'log-query',
  code: 'B7-010',
  group: 'ops7',
  order: 809,
  who: ['admin'],
  name: 'Log query: search the rotating server log by level, time window and text',
  summary:
    'Reads app.log and its rotated files in the data directory, parses each JSON line, and returns the newest matches. Lines that are not valid JSON are counted, not shown.',
  actions: [
    get(
      'Search logs',
      '/api/v1/b7/ops/logs',
      {
        type: 'table',
        rows: 'lines',
        cols: [
          { key: 'ts', label: 'Time' },
          { key: 'level', label: 'Level' },
          { key: 'msg', label: 'Message' },
          { key: 'meta', label: 'Detail' },
        ],
        note: 'summary',
      },
      {
        auto: true,
        fields: [
          F.sel('level', 'Level', ['error', 'warn', 'info'], ''),
          F.text('q', 'Text contains'),
          F.num('sinceMin', 'Last N minutes', 60),
          F.num('limit', 'Max lines', 100),
        ],
      },
    ),
  ],
  init(ctx) {
    ctx.route('GET', '/api/v1/b7/ops/logs', { need: 'admin' }, r => {
      const dir = path.join(ctx.cfg.dataDir, 'logs');
      const level = r.query.level || null,
        q = (r.query.q || '').toLowerCase(),
        since = Date.now() - Math.max(1, Math.min(10080, +r.query.sinceMin || 60)) * 60000,
        limit = Math.max(1, Math.min(500, +r.query.limit || 100));
      const lines = [];
      let bad = 0,
        scanned = 0;
      if (!fs.existsSync(dir)) return { lines, summary: 'No log directory yet.' };
      const files = fs
        .readdirSync(dir)
        .filter(n => /^app\.log(\.\d+)?$/.test(n))
        .sort((a, b) =>
          a === 'app.log'
            ? -1
            : b === 'app.log'
              ? 1
              : parseInt(a.split('.').pop()) - parseInt(b.split('.').pop()),
        );
      outer: for (const n of files) {
        const rows = fs.readFileSync(path.join(dir, n), 'utf8').split('\n').filter(Boolean).reverse();
        for (const l of rows) {
          scanned++;
          let j;
          try {
            j = JSON.parse(l);
          } catch {
            bad++;
            continue;
          }
          const t = Date.parse(j.ts);
          if (t < since) break outer;
          if (level && j.level !== level) continue;
          if (q && !l.toLowerCase().includes(q)) continue;
          const { ts, level: lv, msg, ...meta } = j;
          lines.push({
            ts,
            level: lv,
            msg,
            meta: Object.keys(meta).length ? JSON.stringify(meta).slice(0, 300) : '',
          });
          if (lines.length >= limit) break outer;
        }
      }
      return {
        lines,
        scanned,
        unparsable: bad,
        summary: `${lines.length} line(s) from ${scanned} scanned; ${bad} not JSON.`,
      };
    });
  },
});
