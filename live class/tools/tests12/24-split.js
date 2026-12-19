// B12-005/007 (LC-535): the split runs as real separate OS processes: API (LC_ROLE=api), job worker, static UI host, audit service.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { topology } from '../../src/services/b12/613-arch/b12-007-split-topology.js';
const ROOT = path.resolve(path.dirname(decodeURIComponent(new URL(import.meta.url).pathname)), '../..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const jget = async (u, h = {}) => {
  const r = await fetch(u, { headers: h });
  let j = null;
  try {
    j = await r.json();
  } catch {}
  return { s: r.status, j, r };
};
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1 } = W;
  const tp = topology({ data: '/var/lib/measur' });
  ok(
    tp.parts.length === 6 &&
      Object.keys(tp.systemd).length === 4 &&
      /ExecStart=.*tools\/job-worker\.js/.test(tp.systemd['measur-job-worker.service']) &&
      /LC_ROLE=api/.test(tp.systemd['measur-api.service']) &&
      /proxy_pass/.test(tp.nginx),
    'B12-007 the deployment map lists six parts with four systemd units and an nginx file',
  );
  const g = await call(adm.token, 'GET', '/api/v1/b12/arch/topology');
  ok(
    g.s === 200 && g.j.result.parts.some(p => p.name === 'audit-service'),
    'B12-007 the admin page serves the map',
  );
  ok(
    (await call(st1.token, 'GET', '/api/v1/b12/arch/topology')).s === 403,
    'B12-007 students cannot read it',
  );
  // run the real split with the launcher
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-split-'));
  const port = 38000 + Math.floor(Math.random() * 1000),
    ui = port + 1;
  const out = [];
  const p = spawn(
    process.execPath,
    [
      path.join(ROOT, 'tools/split-run.js'),
      '--data',
      data,
      '--api-port',
      String(port),
      '--ui-port',
      String(ui),
    ],
    { cwd: ROOT, env: { ...process.env, LC_LOGIN_RATE: '1000' }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  p.stdout.on('data', d => out.push(String(d)));
  p.stderr.on('data', d => out.push(String(d)));
  try {
    let up = false;
    for (let i = 0; i < 80 && !up; i++) {
      await sleep(250);
      {
        const L = out.join('');
        up =
          L.includes('static-host: http') &&
          L.includes('job-worker: connected') &&
          L.includes('audit-service up');
      }
    }
    ok(
      up,
      'B12-005 the launcher starts the API, then the worker, UI host and audit service' +
        (up ? '' : ': ' + out.join('').slice(-300)),
    );
    const log = out.join('');
    ok(
      /\[job-worker\] job-worker: connected to API, \d+ jobs, role api/.test(log),
      'B12-005 the worker reports it is connected to an API in role api',
    );
    const api = 'http://127.0.0.1:' + port,
      uih = 'http://127.0.0.1:' + ui;
    const h1 = await jget(uih + '/api/v1/health');
    ok(h1.s === 200 && h1.j.status === 'ok', 'B12-007 /api through the static host reaches the API');
    const idx = await fetch(uih + '/');
    const html = await idx.text();
    ok(idx.status === 200 && /<html/i.test(html), 'B12-007 the static host serves the web pages itself');
    const trav = await fetch(uih + '/..%2f..%2fserver.js');
    const tt = await trav.text();
    ok(
      !/createServer|import /.test(tt.slice(0, 400)) || /<html/i.test(tt),
      'B12-007 the static host does not serve files outside the frontend folder',
    );
    const lg = await (
      await fetch(api + '/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ externalId: 'ADM001', password: 'demo123' }),
      })
    ).json();
    const A = (m, u, b) =>
      fetch(api + u, {
        method: m,
        headers: {
          authorization: 'Bearer ' + lg.token,
          'content-type': 'application/json',
          'x-nonce': Math.random().toString(36).slice(2) + Date.now(),
          'x-ts': String(Date.now()),
        },
        body: b ? JSON.stringify(b) : undefined,
      }).then(async r => ({ s: r.status, j: await r.json().catch(() => null) }));
    const key = fs.readFileSync(path.join(data, 'internal.key'), 'utf8').trim();
    const noKey = await jget(api + '/api/v1/b12/internal/jobs');
    const badKey = await jget(api + '/api/v1/b12/internal/jobs', { 'x-internal-key': 'x'.repeat(64) });
    ok(
      noKey.s === 401 && badKey.s === 401,
      'B12-005 the internal job API refuses calls without the internal key',
    );
    const jobs = await jget(api + '/api/v1/b12/internal/jobs', { 'x-internal-key': key });
    ok(
      jobs.s === 200 && jobs.j.role === 'api' && jobs.j.jobs.length > 20,
      'B12-005 the API lists its automations (role=api): ' + jobs.j?.jobs?.length,
    );
    // the API process runs no timers itself: pick a fast job and show the worker, not a timer, ran it
    const fast = jobs.j.jobs.filter(j => j.everyMs <= 5000).map(j => j.id);
    await sleep(6500);
    const j2 = await jget(api + '/api/v1/b12/internal/jobs', { 'x-internal-key': key });
    const ran = j2.j.jobs.filter(j => j.runs > 0).length;
    ok(ran > 0, `B12-005 the worker process ran ${ran} automations over the internal API`);
    const pr = await A('GET', '/api/v1/b12/arch/processes');
    const names = pr.j.result.processes
      .filter(x => x.state === 'up')
      .map(x => x.name)
      .sort()
      .join(',');
    ok(
      pr.j.result.role === 'api' &&
        !pr.j.result.inProcessTimers &&
        /job-worker/.test(names) &&
        /static-host/.test(names),
      'B12-005 the admin sees the processes: ' + names,
    );
    const as = await new Promise(async r => {
      for (let i = 0; i < 20; i++) {
        try {
          const s = JSON.parse(fs.readFileSync(path.join(data, 'audit-service', 'status.json'), 'utf8'));
          return r(s);
        } catch {
          await sleep(300);
        }
      }
      r(null);
    });
    ok(as?.state === 'ok', 'B12-005 the audit service process is verifying the ledger');
    // supervision: kill the worker, the launcher restarts it
    const pid = (await A('GET', '/api/v1/b12/arch/processes')).j.result.processes.find(
      x => x.name === 'job-worker',
    ).pid;
    process.kill(pid, 'SIGKILL');
    let back = false;
    for (let i = 0; i < 40 && !back; i++) {
      await sleep(300);
      back = /job-worker\] job-worker: connected/.test(out.join('').split('exited')[1] || '');
    }
    ok(back, 'B12-005 a killed job worker is restarted by the launcher and reconnects');
  } finally {
    p.kill('SIGTERM');
    await sleep(1800);
    if (p.exitCode === null) p.kill('SIGKILL');
  }
}
