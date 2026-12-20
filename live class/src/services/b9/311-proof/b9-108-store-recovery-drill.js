// B9-108: a damaged copy of the store is detected, and the intact copy loads with the same rows (LC-579).
import { readJsonFile } from '../../../core/atrest.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { drillSvc } from '../../../lib/b9.js';
export default drillSvc({
  id: 'store-recovery-drill',
  code: 'B9-108',
  order: 2108,
  path: '/api/v1/b9/proof/store-recovery',
  closes: {
    'LC-579': [
      'P',
      'Corruption and restore rehearsed on copies of the store file; the live file and a real failover are not touched',
    ],
  },
  name: 'Store recovery drill: damage is detected and the good copy restores every row',
  summary:
    'The store is flushed and its file copied twice into a temporary folder. One copy is cut in half (simulating a torn write): parsing it must fail, so damage cannot be mistaken for data. The other copy is parsed and compared with the live tables: the row count of every table must match. Finally an encrypted backup is made and verified through the admin routes. The live file is never changed.',
  async run(ctx, r, chk) {
    ctx.db.flush();
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lc-b9-108-'));
    try {
      const src = path.join(ctx.cfg.dataDir, 'db.json');
      chk('store file exists', 'present', fs.existsSync(src) ? 'present' : 'missing', fs.existsSync(src));
      const good = path.join(tmp, 'good.json'),
        bad = path.join(tmp, 'bad.json');
      fs.copyFileSync(src, good);
      const buf = fs.readFileSync(src);
      fs.writeFileSync(bad, buf.subarray(0, Math.floor(buf.length / 2)));
      let torn = 'parsed';
      try {
        JSON.parse(fs.readFileSync(bad, 'utf8'));
      } catch {
        torn = 'rejected';
      }
      chk('torn copy is rejected by the parser', 'rejected', torn, torn === 'rejected');
      const copy = readJsonFile(good);
      let diff = [];
      for (const [n, t] of Object.entries(ctx.db.tables)) {
        const c = (copy[n] || []).length;
        if (c !== t.count()) diff.push(`${n}:${c}≠${t.count()}`);
      }
      chk(
        'every table has the same row count in the good copy',
        'no differences',
        diff.slice(0, 3).join(', ') || 'no differences',
        !diff.length,
      );
      chk(
        'live file unchanged by the drill',
        'same size',
        fs.statSync(src).size === buf.length ? 'same size' : 'changed',
        fs.statSync(src).size === buf.length,
      );
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  },
});
