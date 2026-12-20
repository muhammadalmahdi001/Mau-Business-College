// shared helpers for smoke3 and group tests
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
export async function start(env = {}) {
  Object.assign(process.env, { LC_LOGIN_RATE: '1000' }, env);
  const { boot } = await import('../../server.js');
  const ctx = await boot({
    port: 0,
    dataDir: path.join(os.tmpdir(), 'lc-b3-' + Date.now() + '-' + Math.floor(Math.random() * 1e6)),
  });
  const base = 'http://127.0.0.1:' + ctx.port;
  const call = async (tok, method, p, body, extra = {}) => {
    const r = await fetch(base + p, {
      method,
      headers: {
        ...(body !== undefined && !extra.rawBody ? { 'content-type': 'application/json' } : {}),
        ...(tok ? { authorization: 'Bearer ' + tok } : {}),
        'x-nonce': crypto.randomBytes(8).toString('hex'),
        'x-ts': String(Date.now()),
        ...(extra.headers || {}),
      },
      body: body === undefined ? undefined : extra.rawBody ? body : JSON.stringify(body),
    });
    const ct = r.headers.get('content-type') || '';
    let j = null,
      buf = null;
    if (extra.binary) buf = Buffer.from(await r.arrayBuffer());
    else {
      const t = await r.text();
      try {
        j = ct.includes('json') ? JSON.parse(t) : t;
      } catch {
        j = t;
      }
    }
    return { s: r.status, j, buf, h: r.headers };
  };
  const login = async ext =>
    (await call(null, 'POST', '/api/v1/auth/login', { externalId: ext, password: 'demo123' })).j;
  let pass = 0,
    fail = 0;
  const fails = [];
  const ok = (c, m) => {
    c ? pass++ : (fail++, fails.push(m), console.log('  FAIL:', m));
  };
  return { ctx, base, call, login, ok, summary: () => ({ pass, fail, fails }) };
}
