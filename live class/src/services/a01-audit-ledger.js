import fs from 'node:fs';
import path from 'node:path';
import { canonical, sha256, uid } from '../core/util.js';
export default {
  id: 'audit-ledger',
  order: 1,
  codes: {
    'LC-277': ['B', 'Dedicated append-only audit ledger (JSONL, fsync per event)'],
    'LC-278': ['B', 'Unique audit event id'],
    'LC-279': ['B', 'Event type/session/actor/role/server time/target recorded'],
    'LC-280': ['B', 'Event source and correlation id'],
    'LC-281': ['B', 'Policy version on every event'],
    'LC-295': ['B', 'Versioned event schema (v1)'],
    'LC-296': ['B', 'Canonical payload serialisation before hashing'],
    'LC-297': ['B', 'SHA-256 hash per event'],
    'LC-298': ['B', 'Previous-hash chain'],
    'LC-312': ['B', 'Chain tip recovered after restart'],
    'LC-313': ['B', 'Duplicate business events suppressed by idempotency key'],
    'LC-294': ['P', 'Server-controlled timestamps', 'No NTP/time-sync strategy documented or monitored yet'],
    'LC-582': [
      'P',
      'Fail-closed on audit write failure',
      'Only audit path fails closed; other security-critical paths not yet defined',
    ],
  },
  init(ctx) {
    const dir = process.env.LC_LEDGER_DIR || path.join(ctx.cfg.dataDir, 'ledger');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'ledger.jsonl');
    let seq = 0,
      prev = '0'.repeat(64);
    const keys = new Map();
    if (fs.existsSync(file))
      for (const l of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
        const e = JSON.parse(l);
        seq = e.seq;
        prev = e.hash;
        if (e.idempotencyKey) keys.set(e.idempotencyKey, e.id);
      }
    const fd = fs.openSync(file, 'a');
    let size = fs.fstatSync(fd).size;
    const health = { ok: true, failures: 0, lastError: null, lastFailureAt: null, truncatedBytes: 0 };
    ctx.audit = {
      timings: [],
      file,
      dir,
      health,
      tip: () => ({ seq, hash: prev }),
      append(e) {
        if (e.idempotencyKey && keys.has(e.idempotencyKey))
          return { duplicate: true, id: keys.get(e.idempotencyKey) };
        const ev = {
          v: 1,
          id: uid('aud'),
          seq: seq + 1,
          ts: Date.now(),
          type: e.type,
          sessionId: e.sessionId ?? null,
          actorId: e.actorId ?? 'system',
          actorRole: e.actorRole ?? 'system',
          targetId: e.targetId ?? null,
          source: e.source || 'live-class-api',
          correlationId: e.correlationId || null,
          policyVersion: ctx.cfg.policyVersion,
          payload: e.payload ?? {},
          idempotencyKey: e.idempotencyKey ?? null,
          prevHash: prev,
        };
        ev.hash = sha256(canonical(ev));
        const t0 = process.hrtime.bigint();
        const line = JSON.stringify(ev) + '\n';
        try {
          const wrote = fs.writeSync(fd, line);
          if (wrote < Buffer.byteLength(line)) {
            const se = new Error('short write: disk full');
            se.code = 'ENOSPC';
            throw se;
          }
          fs.fsyncSync(fd);
          size += Buffer.byteLength(line);
          health.ok = true;
        } catch (e) {
          /* B12-008: a full disk can leave half a line behind; cut the file back to the last complete event so the chain stays valid and later appends are clean */ health.ok = false;
          health.failures++;
          health.lastError = e.code || e.message;
          health.lastFailureAt = Date.now();
          try {
            const cut = fs.fstatSync(fd).size - size;
            if (cut > 0) {
              fs.ftruncateSync(fd, size);
              health.truncatedBytes += cut;
            }
          } catch {}
          throw e;
        }
        ctx.audit.timings.push(Number(process.hrtime.bigint() - t0) / 1e6);
        if (ctx.audit.timings.length > 2000) ctx.audit.timings.shift();
        seq = ev.seq;
        prev = ev.hash;
        if (ev.idempotencyKey) keys.set(ev.idempotencyKey, ev.id);
        ctx.bus.emit('audit', ev);
        return ev;
      },
      read() {
        return fs.existsSync(file)
          ? fs
              .readFileSync(file, 'utf8')
              .split('\n')
              .filter(Boolean)
              .map(l => JSON.parse(l))
          : [];
      },
    };
    ctx.log.audit = (r, type, payload, targetId) =>
      ctx.audit.append({
        type,
        sessionId: r.session?.id,
        actorId: r.user?.id,
        actorRole: r.access?.relation || r.user?.role,
        targetId,
        correlationId: r.correlationId,
        payload,
      });
    ctx.auditR = ctx.log.audit;
  },
};
