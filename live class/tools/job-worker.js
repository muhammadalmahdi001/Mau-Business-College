// Separate background-job process (B12-005, LC-535). Runs the API server's automations on schedule by calling its internal job API; holds no data of its own, so it can be restarted or moved freely.
// Usage: node tools/job-worker.js --api http://127.0.0.1:3000 --key-file data/internal.key [--tick 1000]   (or --key <hex> / LC_INTERNAL_KEY)
import fs from 'node:fs';
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i < 0 ? d : process.argv[i + 1];
};
const api = arg('api', process.env.LC_API_URL || 'http://127.0.0.1:3000').replace(/\/$/, ''),
  tick = +arg('tick', 1000);
const kf = arg('key-file');
const key = arg('key', process.env.LC_INTERNAL_KEY) || (kf && fs.readFileSync(kf, 'utf8').trim());
if (!key) {
  console.error('job-worker: need --key, --key-file or LC_INTERNAL_KEY');
  process.exit(3);
}
const H = { 'x-internal-key': key, 'content-type': 'application/json' };
const startedAt = Date.now();
const due = new Map();
const busy = new Set();
let lastBeat = 0,
  up = false;
async function loop() {
  try {
    const r = await fetch(api + '/api/v1/b12/internal/jobs', {
      headers: H,
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error('jobs ' + r.status);
    const j = await r.json();
    if (!up) {
      console.log('job-worker: connected to API,', j.jobs.length, 'jobs, role', j.role);
      up = true;
    }
    for (const job of j.jobs) {
      if (!job.enabled || busy.has(job.id)) continue;
      const next = due.get(job.id) ?? (job.lastRunAt ? job.lastRunAt + job.everyMs : j.now + job.everyMs);
      if (j.now >= next) {
        due.set(job.id, j.now + job.everyMs);
        busy.add(job.id);
        fetch(`${api}/api/v1/b12/internal/jobs/${encodeURIComponent(job.id)}/run`, {
          method: 'POST',
          headers: H,
          body: '{}',
          signal: AbortSignal.timeout(120000),
        })
          .catch(e => console.error('job-worker: run failed', job.id, e.message))
          .finally(() => busy.delete(job.id));
      } else if (!due.has(job.id)) due.set(job.id, next);
    }
    if (Date.now() - lastBeat > 15000) {
      lastBeat = Date.now();
      fetch(api + '/api/v1/b12/internal/heartbeat', {
        method: 'POST',
        headers: H,
        body: JSON.stringify({
          name: 'job-worker',
          pid: process.pid,
          startedAt,
          info: 'jobs=' + j.jobs.length,
        }),
      }).catch(() => {});
    }
  } catch (e) {
    if (up) console.error('job-worker: API unreachable:', e.message);
    up = false;
  }
}
setInterval(loop, tick);
loop();
process.on('SIGTERM', () => process.exit(0));
