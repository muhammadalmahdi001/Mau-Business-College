// Tests for B11-024 (app integrity) and B11-056 (relay supervisor).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { moduleGraph, manifest, walkFiles } from '../../src/services/b11/512-room/b11-024-spa-integrity.js';
import { binaryFound } from '../../src/services/b11/516-secure/b11-056-turn-supervisor.js';
export default async function (t, W) {
  const { ctx, call, ok } = t;
  const { adm, st1 } = W;
  const g = moduleGraph(path.resolve(ctx.cfg.frontendDir), ['js/app.js']);
  ok(
    g.missing.length === 0 && g.reached.length > 15,
    `B11-024 every module the app imports exists (${g.reached.length} modules reached)`,
  );
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-spa-'));
  fs.mkdirSync(path.join(d, 'js'));
  fs.writeFileSync(
    path.join(d, 'js/app.js'),
    "import { a } from './a.js'; import './gone.js'; const m = await import('/js/live/' + name);",
  );
  fs.writeFileSync(path.join(d, 'js/a.js'), "export const a = 1; export * from '/js/b.js';");
  const bg = moduleGraph(d, ['js/app.js']);
  ok(
    bg.missing
      .map(m => m.module)
      .sort()
      .join() === 'js/b.js,js/gone.js' && bg.dynamicOnly.includes('js/app.js'),
    'B11-024 a broken import (including through a re-export) is found and dynamic imports are listed separately',
  );
  const m = manifest(d);
  ok(
    m.length === 2 &&
      m.every(x => /^sha384-[A-Za-z0-9+/=]{64}$/.test(x.integrity)) &&
      walkFiles(d).length === 2,
    'B11-024 the manifest holds a SHA-384 integrity value per file',
  );
  fs.rmSync(d, { recursive: true, force: true });
  let r = await call(adm.token, 'GET', '/api/v1/b11/spa/check');
  ok(r.s === 200 && r.j.result.ok && r.j.result.modulesReached > 15, 'B11-024 the route checks the real app');
  r = await call(null, 'GET', '/api/v1/b11/spa/manifest');
  ok(
    r.s === 200 && r.j.assets.some(a => a.path === '/js/app.js' && a.integrity.startsWith('sha384-')),
    'B11-024 the manifest is public for the offline cache',
  );
  r = await call(st1.token, 'GET', '/api/v1/b11/spa/check');
  ok(r.s === 403, 'B11-024 only administrators run the check');
  // relay supervisor with a stand-in relay program
  const bin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lc-turn-')), 'turnserver');
  fs.writeFileSync(
    bin,
    '#!/bin/sh\n[ "$1" = "--version" ] && { echo stub-relay 1.0; exit 0; }\necho "relay started $2"\nexec sleep 600\n',
    { mode: 0o755 },
  );
  process.env.LC_TURN_BIN = bin;
  process.env.LC_TURN_RESTART_BASE_MS = '40';
  process.env.LC_TURN_PUBLIC_IP = '203.0.113.9';
  ok(
    binaryFound(bin) && !binaryFound('/nonexistent/turnserver'),
    'B11-056 the relay program is found or reported missing',
  );
  r = await call(adm.token, 'POST', '/api/v1/b11/turn/start', {});
  ok(r.s === 200, 'B11-056 the relay is started');
  await new Promise(x => setTimeout(x, 300));
  r = await call(adm.token, 'GET', '/api/v1/b11/turn/status');
  ok(
    r.j.result.running && r.j.result.tail.some(l => /relay started/.test(l)),
    'B11-056 the relay runs and its output is kept',
  );
  const conf = fs.readFileSync(path.join(ctx.cfg.dataDir, 'turnserver.conf'), 'utf8');
  ok(
    /use-auth-secret/.test(conf) &&
      /static-auth-secret=.{16,}/.test(conf) &&
      /external-ip=203\.0\.113\.9/.test(conf) &&
      /denied-peer-ip=10\.0\.0\.0-10\.255\.255\.255/.test(conf) &&
      /denied-peer-ip=127\.0\.0\.0/.test(conf) &&
      /no-cli/.test(conf) &&
      (fs.statSync(path.join(ctx.cfg.dataDir, 'turnserver.conf')).mode & 0o077) === 0,
    'B11-056 the generated configuration uses time-limited credentials, blocks private peers and is readable only by its owner',
  );
  const pid = ctx.b11.turn.state.proc.pid;
  process.kill(pid, 'SIGKILL');
  await new Promise(x => setTimeout(x, 700));
  r = await call(adm.token, 'GET', '/api/v1/b11/turn/status');
  ok(
    r.j.result.running && ctx.b11.turn.state.proc.pid !== pid && r.j.result.restarts >= 1,
    'B11-056 a killed relay is restarted by the supervisor',
  );
  r = await call(adm.token, 'POST', '/api/v1/b11/turn/stop', {});
  await new Promise(x => setTimeout(x, 300));
  r = await call(adm.token, 'GET', '/api/v1/b11/turn/status');
  ok(!r.j.result.running && !r.j.result.wanted, 'B11-056 after stop it stays stopped');
  process.env.LC_TURN_BIN = '/nonexistent/turnserver';
  r = await call(adm.token, 'POST', '/api/v1/b11/turn/start', {});
  ok(r.s === 501, 'B11-056 starting without the program installed says so');
  delete process.env.LC_TURN_BIN;
  delete process.env.LC_TURN_RESTART_BASE_MS;
  delete process.env.LC_TURN_PUBLIC_IP;
  fs.rmSync(path.dirname(bin), { recursive: true, force: true });
}
