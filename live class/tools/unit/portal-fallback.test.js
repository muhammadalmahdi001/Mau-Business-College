import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startMockPortal } from '../mock-portal.js';
test('B13-001 portal outage fallback', async () => {
  const mp = await startMockPortal({ key: 'k'.repeat(30) });
  process.env.LC_PORTAL_URL = mp.url;
  process.env.LC_PORTAL_KEY = mp.key;
  const { boot } = await import('../../server.js');
  const ctx = await boot({ port: 0, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'lc-')) });
  try {
    await ctx.b3.portal.syncNow();
    assert.equal(await ctx.portal.authenticate('MS001', 'wrong'), null);
    assert.equal(await ctx.portal.authenticate('MS001', 'nope-never-cached'), null);
    const ok = await ctx.portal.authenticate('MS001', 'demo123');
    assert.equal(ok.role, 'student');
    await mp.close(); // portal goes down
    assert.equal((await ctx.portal.authenticate('MS001', 'demo123')).externalId, 'MS001');
    assert.equal(await ctx.portal.authenticate('MS001', 'wrong'), null);
    assert.equal(await ctx.portal.authenticate('MS002', 'demo123'), null); // never signed in before
    assert.equal(await ctx.portal.authenticate('ADM001', 'demo123'), null); // admins never fall back
  } finally {
    await ctx.stop();
  }
});
