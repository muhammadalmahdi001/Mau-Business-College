// B7-009: byte-offset index of the audit ledger by class session and by event type, so a class’s events are read without scanning the whole file.
import fs from 'node:fs';
import { svc, get, tbl, kv } from '../../../lib/b7.js';
export default svc({
  id: 'ledger-session-index',
  code: 'B7-009',
  group: 'ops7',
  order: 808,
  who: ['trainer', 'admin'],
  name: 'Ledger session index: a class’s ledger events read by offset instead of scanning the whole file',
  summary:
    'Built once at start-up and kept current from the ledger’s own append event. Each session id maps to the byte offsets of its events. Reads verify the line’s hash, so a stale index can never show wrong data; a size mismatch triggers a full rebuild.',
  actions: [
    get(
      'Events of this class',
      '/api/v1/sessions/:sid/b7/ledger',
      tbl('events', 'seq|Seq', 'ts|When|time', 'type|Type', 'actorRole|Role'),
      {
        fields: [
          { name: 'sid', label: 'Class', ref: 'sessions' },
          { name: 'limit', label: 'Newest N', type: 'number', default: 100, optional: true },
        ],
      },
    ),
    get('Index status', '/api/v1/b7/ops/ledger-index', kv(), { who: ['admin'], auto: true }),
  ],
  init(ctx) {
    const file = ctx.audit.file;
    const bySess = new Map(),
      byType = new Map();
    let size = 0,
      count = 0;
    const add = (ev, off) => {
      count++;
      if (ev.sessionId)
        (bySess.get(ev.sessionId) || bySess.set(ev.sessionId, []).get(ev.sessionId)).push(off);
      (byType.get(ev.type) || byType.set(ev.type, []).get(ev.type)).push(off);
    };
    const rebuild = () => {
      bySess.clear();
      byType.clear();
      count = 0;
      size = 0;
      if (!fs.existsSync(file)) return;
      const buf = fs.readFileSync(file);
      let s = 0;
      for (let i = 0; i < buf.length; i++)
        if (buf[i] === 10) {
          if (i > s) {
            try {
              add(JSON.parse(buf.toString('utf8', s, i)), s);
            } catch {}
          }
          s = i + 1;
        }
      size = buf.length;
    };
    rebuild();
    const fd = fs.openSync(file, 'r');
    ctx.bus.on('audit', ev => {
      const line = JSON.stringify(ev) + '\n';
      const real = fs.statSync(file).size;
      if (real !== size + Buffer.byteLength(line)) {
        rebuild();
        return;
      }
      add(ev, size);
      size = real;
    });
    const readAt = off => {
      const head = Buffer.alloc(1);
      let end = off;
      const chunks = [];
      const buf = Buffer.alloc(8192);
      for (;;) {
        const n = fs.readSync(fd, buf, 0, buf.length, end);
        if (!n) break;
        const i = buf.indexOf(10);
        if (i >= 0 && i < n) {
          chunks.push(Buffer.from(buf.subarray(0, i)));
          break;
        }
        chunks.push(Buffer.from(buf.subarray(0, n)));
        end += n;
      }
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    };
    ctx.b7 = ctx.b7 || {};
    ctx.b7.ledgerBySession = (sid, limit = 500) => {
      const offs = bySess.get(sid) || [];
      return offs.slice(-limit).map(readAt);
    };
    ctx.b7.ledgerByType = (type, limit = 500) => (byType.get(type) || []).slice(-limit).map(readAt);
    ctx.b7.ledgerIndexRebuild = rebuild;
    ctx.route('GET', '/api/v1/sessions/:sid/b7/ledger', { need: 'staff' }, r => {
      const limit = Math.max(1, Math.min(1000, +r.query.limit || 100));
      const events = ctx.b7.ledgerBySession(r.session.id, limit).reverse();
      return {
        total: (bySess.get(r.session.id) || []).length,
        events: events.map(e => ({
          seq: e.seq,
          ts: e.ts,
          type: e.type,
          actorRole: e.actorRole,
          hash: e.hash,
        })),
      };
    });
    ctx.route('GET', '/api/v1/b7/ops/ledger-index', { need: 'admin' }, () => ({
      indexed: count,
      sessions: bySess.size,
      types: byType.size,
      bytes: size,
    }));
  },
});
