// Starts and supervises the split deployment (B12-005/007, LC-535): API process (LC_ROLE=api), job worker, static UI host and audit service, each as its own OS process, restarted with back-off if it exits.
// Usage: node tools/split-run.js [--data data] [--api-port 3000] [--ui-port 8080]   (Ctrl+C / SIGTERM stops everything)
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i < 0 ? d : process.argv[i + 1];
};
const data = path.resolve(arg('data', 'data')),
  apiPort = arg('api-port', '3000'),
  uiPort = arg('ui-port', '8080');
const kids = new Map();
let stopping = false;
function start(name, args, env = {}, onLine) {
  const spawnIt = (delay = 500) => {
    const c = spawn(process.execPath, args, {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    kids.set(name, c);
    const pre = d =>
      String(d)
        .split('\n')
        .filter(Boolean)
        .forEach(l => {
          console.log(`[${name}] ${l}`);
          onLine?.(l);
        });
    c.stdout.on('data', pre);
    c.stderr.on('data', pre);
    c.on('exit', code => {
      if (stopping) return;
      console.log(`[split-run] ${name} exited (${code}); restarting in ${delay} ms`);
      setTimeout(() => spawnIt(Math.min(delay * 2, 15000)), delay);
    });
  };
  spawnIt();
}
function stopAll() {
  stopping = true;
  for (const c of kids.values()) c.kill('SIGTERM');
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGTERM', stopAll);
process.on('SIGINT', stopAll);
const keyFile = path.join(data, 'internal.key');
let apiUp = false;
start('api', ['server.js'], { LC_ROLE: 'api', PORT: apiPort, LC_DATA_DIR: data }, l => {
  if (!apiUp && /on http:\/\/localhost:/.test(l)) {
    apiUp = true;
    const api = 'http://127.0.0.1:' + apiPort;
    start('job-worker', ['tools/job-worker.js', '--api', api, '--key-file', keyFile]);
    start('static-host', [
      'tools/static-host.js',
      '--port',
      uiPort,
      '--api',
      api,
      '--dir',
      'frontend',
      '--key-file',
      keyFile,
    ]);
    start('audit-service', [
      'tools/audit-service.js',
      '--ledger',
      path.join(data, 'ledger'),
      '--anchor',
      path.join(data, 'anchor'),
      '--keys',
      path.join(data, 'audit-service', 'keys'),
      '--out',
      path.join(data, 'audit-service'),
    ]);
    console.log(`[split-run] UI http://localhost:${uiPort}  API http://localhost:${apiPort}`);
  }
});
