// Unit-test helpers (B12-022). Zero dependencies: tests use node:test and node:assert. Each suite boots its own isolated server in a temp folder.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { boot } from '../../server.js';
import { makeLive } from '../lib/seed.js';
import { tokenFor } from '../../src/lib/b7.js';
import { drillLive } from '../../src/lib/b10.js';
export { makeLive, tokenFor, drillLive };
export async function withServer(fn, { dir } = {}) {
  const dataDir = dir || fs.mkdtempSync(path.join(os.tmpdir(), 'lc-unit-'));
  const ctx = await boot({ port: 0, dataDir });
  ctx.kit
    .cfg('disk-space-guard', { warnPct: 15, criticalPct: 5, blockRecordings: true })
    .set({ blockRecordings: false });
  try {
    return await fn(ctx, call(ctx), dataDir);
  } finally {
    await ctx.stop();
  }
}
export const call =
  ctx =>
  async (tok, method, p, body, headers = {}) => {
    const r = await fetch('http://127.0.0.1:' + ctx.port + p, {
      method,
      headers: {
        ...(body !== undefined && !Buffer.isBuffer(body) ? { 'content-type': 'application/json' } : {}),
        ...(tok ? { authorization: 'Bearer ' + tok } : {}),
        'x-nonce': crypto.randomBytes(8).toString('hex'),
        'x-ts': String(Date.now()),
        ...headers,
      },
      body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
    });
    let j = null;
    try {
      j = await r.json();
    } catch {}
    return { s: r.status, j, h: r.headers };
  };
