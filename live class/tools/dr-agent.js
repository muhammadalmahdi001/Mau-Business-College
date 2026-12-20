#!/usr/bin/env node
// Disaster-recovery rehearsal agent (batch 11, B11-089): run on SEPARATE hardware. It restores a backup into an empty folder, starts the system there, checks it, and reports the timings to the platform.
//   node tools/dr-agent.js --backup /path/backup.json --repo /path/to/measur-live-class --report https://class.example.ac.ke/api/v1/b11/dr/report --token <bearer>
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
const arg = k => {
  const i = process.argv.indexOf('--' + k);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const backup = arg('backup'),
  repo = arg('repo') || process.cwd(),
  report = arg('report'),
  token = arg('token');
if (!backup || !fs.existsSync(backup)) {
  console.error('usage: --backup <db.json> [--repo dir] [--report url --token t]');
  process.exit(2);
}
const steps = [];
const step = async (name, fn) => {
  const t0 = Date.now();
  try {
    const detail = await fn();
    steps.push({ name, ok: true, ms: Date.now() - t0, detail: detail ?? null });
    return true;
  } catch (e) {
    steps.push({ name, ok: false, ms: Date.now() - t0, detail: String(e.message).slice(0, 200) });
    return false;
  }
};
const t0 = Date.now();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-dr-'));
const port = 4800 + Math.floor(Math.random() * 100);
let child;
(async () => {
  await step(
    'machine details',
    () =>
      `${os.hostname()} ${os.platform()} ${os.arch()} node ${process.version} cpus=${os.cpus().length} mem=${Math.round(os.totalmem() / 1e9)}GB`,
  );
  if (
    await step('restore the backup into an empty data folder', () => {
      fs.mkdirSync(path.join(tmp, 'data'), { recursive: true });
      JSON.parse(fs.readFileSync(backup, 'utf8'));
      fs.copyFileSync(backup, path.join(tmp, 'data', 'db.json'));
      return fs.statSync(backup).size + ' bytes';
    })
  ) {
    child = spawn(process.execPath, [path.join(repo, 'server.js')], {
      env: { ...process.env, PORT: String(port), LC_DATA_DIR: path.join(tmp, 'data') },
      stdio: 'ignore',
    });
    const up = await step('the system starts and answers health', async () => {
      for (let i = 0; i < 120; i++) {
        await new Promise(r => setTimeout(r, 500));
        try {
          if ((await fetch(`http://127.0.0.1:${port}/api/v1/healthz`)).ok) return `after ${(i + 1) * 0.5}s`;
        } catch {}
      }
      throw new Error('no health answer in 60 s');
    });
    if (up) {
      await step('the frontend page is served', async () => {
        const r = await fetch(`http://127.0.0.1:${port}/`);
        if (!r.ok) throw new Error('status ' + r.status);
        return 'ok';
      });
      await step('the data answers (public settings)', async () => {
        const r = await fetch(`http://127.0.0.1:${port}/api/v1/b11/failover-counts`);
        const j = await r.json();
        return JSON.stringify(j);
      });
    }
  }
  child?.kill('SIGTERM');
  fs.rmSync(tmp, { recursive: true, force: true });
  const out = {
    agent: os.hostname(),
    at: Date.now(),
    totalMs: Date.now() - t0,
    steps,
    ok: steps.every(s => s.ok),
  };
  console.log(JSON.stringify(out, null, 1));
  if (report) {
    try {
      await fetch(report, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: 'Bearer ' + token,
          'x-nonce': Math.random().toString(36).slice(2) + Date.now(),
          'x-ts': String(Date.now()),
        },
        body: JSON.stringify(out),
      });
    } catch (e) {
      console.error('report failed:', e.message);
    }
  }
  process.exit(out.ok ? 0 : 1);
})();
