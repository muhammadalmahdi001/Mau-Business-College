// Batch-10 helper (NOT a feature): start a second copy of this server as a child process on a scratch data directory (used by the recovery, crash and load drills).
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
export const startServer = ({ dataDir, env = {}, root, timeoutMs = 20000 }) =>
  new Promise((ok, no) => {
    fs.mkdirSync(dataDir, { recursive: true });
    const child = spawn(process.execPath, [path.join(root, 'server.js')], {
      cwd: root,
      env: { ...process.env, PORT: '0', LC_DATA_DIR: dataDir, LC_LOGIN_RATE: '1000', ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '',
      err = '';
    const to = setTimeout(() => {
      child.kill('SIGKILL');
      no(new Error('server_start_timeout: ' + (err || out).slice(-400)));
    }, timeoutMs);
    child.stdout.on('data', d => {
      out += d;
      const m = /on http:\/\/localhost:(\d+)/.exec(out);
      if (m) {
        clearTimeout(to);
        ok({
          child,
          port: +m[1],
          base: 'http://127.0.0.1:' + m[1],
          pid: child.pid,
          stop: () =>
            new Promise(r => {
              if (child.exitCode !== null) return r();
              child.once('exit', r);
              child.kill('SIGTERM');
              setTimeout(() => child.kill('SIGKILL'), 4000).unref();
            }),
          kill9: () =>
            new Promise(r => {
              if (child.exitCode !== null || child.signalCode) return r();
              child.once('exit', r);
              child.kill('SIGKILL');
            }),
        });
      }
    });
    child.stderr.on('data', d => {
      err += d;
    });
    child.on('exit', c => {
      clearTimeout(to);
      no(
        new Error(
          'server_exited_' + c + ': ' + (/Error: ([^\n]+)/.exec(err)?.[1] || (err || out).slice(-300)),
        ),
      );
    });
  });
export const scratchDir = tag => fs.mkdtempSync(path.join(os.tmpdir(), 'lc-' + tag + '-'));
export const loginAt = async (base, externalId, password = 'demo123') => {
  const r = await fetch(base + '/api/v1/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ externalId, password }),
  });
  return r.json();
};
export const callAt = async (base, token, method, p, body) => {
  const r = await fetch(base + p, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      'x-nonce': Math.random().toString(36).slice(2) + Date.now(),
      'x-ts': String(Date.now()),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const t = await r.text();
  let j = null;
  try {
    j = JSON.parse(t);
  } catch {
    j = t;
  }
  return { s: r.status, j };
};
