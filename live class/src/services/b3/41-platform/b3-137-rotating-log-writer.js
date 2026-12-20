// B3-137: structured JSON-lines request log written to disk with size-based rotation (5 MB, keeps 5 gzip-compressed generations), personal data kept out (route template, status, duration, correlation id, user id only), plus an admin tail endpoint.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
export const rotate = (file, keep) => {
  for (let i = keep - 1; i >= 1; i--) {
    const a = `${file}.${i}.gz`,
      b = `${file}.${i + 1}.gz`;
    if (fs.existsSync(a)) fs.renameSync(a, b);
  }
  if (fs.existsSync(file)) {
    fs.writeFileSync(`${file}.1.gz`, zlib.gzipSync(fs.readFileSync(file)));
    fs.writeFileSync(file, '');
  }
  const old = `${file}.${keep + 1}.gz`;
  if (fs.existsSync(old)) fs.unlinkSync(old);
};
export default {
  id: 'rotating-log-writer',
  order: 200.3,
  group: 'platform',
  codes: {
    'B3-137': [
      'P',
      'Rotating structured request log: size rotation, gzip generations, PII-free fields, admin tail',
      'local files only: no log shipping or central search',
    ],
  },
  closes: { 'LC-548': ['P', 'Structured, rotated application request logs on disk; still no log shipping'] },
  ui: {
    scope: 'global',
    who: ['admin'],
    title: 'Request log',
    summary:
      'One JSON line per API request: time, method, route template (never the raw URL, so no tokens or names), status, milliseconds, correlation id and user id. Rotates at 5 MB, keeps 5 compressed files.',
    actions: [
      {
        id: 'tail',
        label: 'Last lines',
        method: 'GET',
        path: '/api/v1/b3/logs/tail',
        fields: [
          { name: 'n', label: 'Lines', type: 'number', default: 50, optional: true },
          { name: 'minStatus', label: 'Only status ≥', type: 'number', default: 0, optional: true },
        ],
        auto: true,
        render: {
          type: 'table',
          rows: 'lines',
          cols: [
            { key: 'ts', label: 'Time', fmt: 'time' },
            { key: 'm', label: 'Method' },
            { key: 'p', label: 'Route' },
            { key: 's', label: 'Status' },
            { key: 'ms', label: 'ms' },
            { key: 'u', label: 'User' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const dir = path.join(ctx.cfg.dataDir, 'logs');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'requests.jsonl');
    const MAX = +(process.env.LC_LOG_MAX_BYTES || 5 * 1024 * 1024);
    let size = fs.existsSync(file) ? fs.statSync(file).size : 0;
    const fd = () => fs.openSync(file, 'a');
    const write = o => {
      const line = JSON.stringify(o) + '\n';
      if (size + line.length > MAX) {
        rotate(file, 5);
        size = 0;
      }
      fs.appendFileSync(file, line);
      size += line.length;
    };
    ctx.hooks.around.push(async (r, route, next) => {
      const t0 = process.hrtime.bigint();
      let status = 200;
      try {
        return await next();
      } catch (e) {
        status = e.status || 500;
        throw e;
      } finally {
        write({
          ts: Date.now(),
          m: r.method,
          p: route.p,
          s: status,
          ms: Math.round(Number(process.hrtime.bigint() - t0) / 1e5) / 10,
          c: r.correlationId,
          u: r.user?.id || null,
        });
      }
    });
    ctx.route('GET', '/api/v1/b3/logs/tail', { need: 'any', roles: ['admin'] }, r => {
      const b = ctx.validate(r.query, { n: 'int:1..500?', minStatus: 'int:0..599?' });
      const lines = fs
        .readFileSync(file, 'utf8')
        .split('\n')
        .filter(Boolean)
        .slice(-2000)
        .map(l => {
          try {
            return JSON.parse(l);
          } catch {
            return null;
          }
        })
        .filter(x => x && x.s >= (b.minStatus ?? 0))
        .slice(-(b.n ?? 50))
        .reverse();
      return { lines, files: fs.readdirSync(dir).filter(f => f.startsWith('requests')).length };
    });
  },
};
