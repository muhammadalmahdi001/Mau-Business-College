// B6-060: sets the minimum time evidence is kept (never below one year), shows how much of the ledger is older than that floor, and writes a hashed archive segment of old events without removing them.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { svc, act, get, kv, F, sha } from '../../../lib/b6.js';
export default svc({
  id: 'ledger-retention-floor',
  code: 'B6-060',
  group: 'admin6',
  order: 700,
  who: ['admin', 'auditor'],
  st: 'P',
  name: 'Ledger retention floor: minimum evidence period and hashed archive segments',
  closes: {
    'LC-492': [
      'P',
      'Audit retention floor configurable (minimum 365 days) with archive segments; the legal period itself is the college’s decision',
    ],
  },
  limit:
    'The ledger is never deleted by this service; segments are extra compressed copies with a manifest. The correct retention period is a legal decision; the floor here only stops it being set below a year.',
  summary:
    'The floor (days) can be raised or lowered but not below 365. The report counts events older than the floor. “Write segment” compresses those events into archive/ledger-<from>-<to>.jsonl.gz and records its SHA-256 in a manifest and in the ledger.',
  actions: [
    get('Policy', '/api/v1/b6/admin/ledger-retention', kv(), { auto: true }),
    act('set', 'Set floor', 'PUT', '/api/v1/b6/admin/ledger-retention', kv(), {
      fields: [F.num('floorDays', 'Minimum retention (days, at least 365)', 2555)],
    }),
    act('segment', 'Write archive segment', 'POST', '/api/v1/b6/admin/ledger-retention/segment', kv(), {
      confirm: 'Write a compressed copy of events older than the floor?',
    }),
  ],
  init(ctx) {
    const cfg = ctx.kit.cfg('ledger-retention', { floorDays: 2555 });
    const old = () => {
      const lim = Date.now() - cfg.get().floorDays * 864e5;
      return ctx.audit.read().filter(e => e.ts < lim);
    };
    const dir = path.join(ctx.cfg.dataDir, 'ledger', 'archive');
    const man = path.join(dir, 'manifest.jsonl');
    ctx.route(
      'GET',
      '/api/v1/b6/admin/ledger-retention',
      { need: 'any', roles: ['admin', 'auditor'] },
      () => {
        const o = old();
        const m = fs.existsSync(man)
          ? fs
              .readFileSync(man, 'utf8')
              .split('\n')
              .filter(Boolean)
              .map(l => JSON.parse(l))
          : [];
        return {
          floorDays: cfg.get().floorDays,
          ledgerEvents: ctx.audit.tip().seq,
          olderThanFloor: o.length,
          segments: m.length,
          lastSegmentSeq: m.length ? m[m.length - 1].toSeq : 0,
        };
      },
    );
    ctx.route('PUT', '/api/v1/b6/admin/ledger-retention', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { floorDays: 'int:365..36500' });
      const before = cfg.get().floorDays;
      cfg.set(b);
      ctx.log.audit(r, 'b6.ledger_retention.changed', { before, after: b.floorDays });
      return { floorDays: b.floorDays };
    });
    ctx.route('POST', '/api/v1/b6/admin/ledger-retention/segment', { need: 'admin' }, r => {
      const o = old();
      const m = fs.existsSync(man)
        ? fs
            .readFileSync(man, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map(l => JSON.parse(l))
        : [];
      const from = (m.length ? m[m.length - 1].toSeq : 0) + 1;
      const ev = o.filter(e => e.seq >= from);
      if (!ev.length) return { written: false, reason: 'nothing_new' };
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const body = zlib.gzipSync(ev.map(e => JSON.stringify(e)).join('\n') + '\n');
      const f = path.join(dir, `ledger-${ev[0].seq}-${ev[ev.length - 1].seq}.jsonl.gz`);
      fs.writeFileSync(f, body, { mode: 0o400 });
      const rec = {
        file: path.basename(f),
        fromSeq: ev[0].seq,
        toSeq: ev[ev.length - 1].seq,
        lastHash: ev[ev.length - 1].hash,
        sha256: sha(body.toString('latin1')),
        at: Date.now(),
      };
      fs.appendFileSync(man, JSON.stringify(rec) + '\n');
      ctx.log.audit(r, 'b6.ledger_segment.written', rec);
      return { written: true, ...rec };
    });
  },
});
