// B9-114: a copy of the data with the schema version removed and thousands of extra rows is booted by a second process; migrations must re-run without losing a row (LC-612).
import { readJsonFile } from '../../../core/atrest.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { drillSvc, copyDir, childOn } from '../../../lib/b9.js';
export default drillSvc({
  id: 'migration-rehearsal-drill',
  code: 'B9-114',
  order: 2114,
  path: '/api/v1/b9/proof/migration-rehearsal',
  closes: {
    'LC-612': [
      'B',
      'Migrations re-run on a copy of the data that was rolled back to schema 0 and inflated with 5000 rows; no row lost, schema version reached',
    ],
  },
  name: 'Migration rehearsal drill: old-schema data with thousands of rows boots and migrates',
  summary:
    'The data directory is copied to a temporary folder. In the copy the schema row is removed (so every migration must run again), the default settings those migrations add are stripped, and 5,000 synthetic chat rows are added. A second server process boots on the copy. It must reach “listening”, report schema version 2 with both migrations in history, restore the stripped settings, and keep every original and synthetic row. The live data is untouched.',
  async run(ctx, r, chk) {
    ctx.db.flush();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-b9-114-'));
    try {
      copyDir(ctx.cfg.dataDir, tmp, ['logs', 'recordings', 'materials', 'backups', 'archive']);
      const f = path.join(tmp, 'db.json');
      const db = readJsonFile(f);
      const before = Object.fromEntries(Object.entries(db).map(([k, v]) => [k, v.length]));
      db.kv = db.kv.filter(x => x.id !== 'schema');
      const sc = db.kv.find(x => x.id === 'sysconf');
      if (sc) {
        delete sc.v.libraryDomains;
        delete sc.v.mfaRequiredRoles;
      }
      db.chat = db.chat || [];
      for (let i = 0; i < 5000; i++)
        db.chat.push({
          id: 'cht_mig' + i,
          sessionId: 'ses_none',
          userId: 'use_none',
          kind: 'msg',
          text: 'migration drill ' + i,
          ts: Date.now() - i * 1000,
        });
      const addedChat = db.chat.length;
      fs.writeFileSync(f, JSON.stringify(db));
      chk(
        'copy prepared with 5000 extra rows and schema removed',
        '> 5000 chat rows',
        addedChat,
        addedChat >= 5000,
      );
      const c = await childOn(ctx, tmp);
      chk(
        'second process boots on the old-schema copy',
        'listening',
        c.error ? 'failed: ' + c.error : 'listening',
        !c.error,
      );
      if (c.error) return;
      let ver = null;
      try {
        const lg = await fetch(`http://127.0.0.1:${c.port}/api/v1/auth/login`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ externalId: 'ADM001', password: 'demo123' }),
        });
        const t = (await lg.json()).token;
        const s = await fetch(`http://127.0.0.1:${c.port}/api/v1/admin/schema`, {
          headers: { authorization: 'Bearer ' + t },
        });
        ver = await s.json();
      } catch {}
      chk('schema version reached', 2, ver?.version, ver?.version === 2);
      chk('both migrations in the history', 2, ver?.history?.length, ver?.history?.length === 2);
      await c.stop();
      const after = readJsonFile(f);
      const lost = Object.entries(before)
        .filter(([k, n]) => k !== 'chat' && (after[k] || []).length < n)
        .map(([k]) => k);
      chk('no original table lost rows', 'none', lost.join(', ') || 'none', !lost.length);
      chk('synthetic chat rows all kept', addedChat, after.chat.length, after.chat.length >= addedChat);
      const sc2 = after.kv.find(x => x.id === 'sysconf');
      chk(
        'stripped defaults restored by migration',
        'both present',
        sc2?.v?.libraryDomains && sc2?.v?.mfaRequiredRoles ? 'both present' : 'missing',
        !!(sc2?.v?.libraryDomains && sc2?.v?.mfaRequiredRoles),
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  },
});
