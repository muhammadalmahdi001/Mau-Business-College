// B6-004: an independent witness chain: for every ledger event, (seq, hash) is appended to a second file with its own hash chain.
import fs from 'node:fs';
import path from 'node:path';
import { svc, get, kv, sha } from '../../../lib/b6.js';
export default svc({
  id: 'ledger-witness',
  code: 'B6-004',
  group: 'ledger6',
  order: 603,
  who: ['admin', 'auditor'],
  st: 'P',
  name: 'Ledger witness chain: second, separately chained record of every event hash',
  closes: {
    'LC-315': ['P', 'Witness chain makes a one-file rewrite of the ledger detectable'],
    'LC-301': ['P', 'Witness copy kept in a separate path (LC_WITNESS_DIR)'],
  },
  limit:
    'The witness file sits on the same host unless LC_WITNESS_DIR points to storage the app account cannot rewrite. Someone who can rewrite both files and recompute both chains is not stopped.',
  summary:
    'Writes one short line per ledger event to a separate file: sequence, event hash and a running witness hash. B6-005 compares the two files; changing only one of them is detected.',
  actions: [get('Witness status', '/api/v1/b6/ledger/witness', kv(), { auto: true })],
  init(ctx) {
    const dir = process.env.LC_WITNESS_DIR || path.join(ctx.cfg.dataDir, 'witness');
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path.join(dir, 'witness.jsonl');
    let last = { seq: 0, w: '0'.repeat(64) };
    if (fs.existsSync(file)) {
      const ls = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
      if (ls.length) last = JSON.parse(ls[ls.length - 1]);
    }
    const fd = fs.openSync(file, 'a', 0o600);
    const catchUp = () => {
      const evs = ctx.audit.read().filter(e => e.seq > last.seq);
      for (const e of evs) write(e);
    };
    const write = e => {
      if (e.seq <= last.seq) return;
      const w = sha(last.w + ':' + e.seq + ':' + e.hash);
      const rec = { seq: e.seq, hash: e.hash, ts: e.ts, w };
      fs.writeSync(fd, JSON.stringify(rec) + '\n');
      last = rec;
    };
    catchUp();
    ctx.bus.on('audit', e => {
      try {
        if (e.seq === last.seq + 1) write(e);
        else catchUp();
      } catch (err) {
        ctx.log.error('witness_write_failed', { msg: String(err.message) });
      }
      fs.fsyncSync(fd);
    });
    ctx.witness = {
      file,
      dir,
      read: () =>
        fs
          .readFileSync(file, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map(l => JSON.parse(l)),
      tip: () => last,
    };
    ctx.route('GET', '/api/v1/b6/ledger/witness', { need: 'any', roles: ['admin', 'auditor'] }, () => ({
      file,
      dir,
      entries: last.seq,
      tip: last.w,
      ledgerTip: ctx.audit.tip().seq,
      separatePathConfigured: !!process.env.LC_WITNESS_DIR,
    }));
  },
});
