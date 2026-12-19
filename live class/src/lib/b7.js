// Batch-7 helpers (NOT a feature). Re-exports the batch-6 builders (svc/get/act/tbl/kv/F/autoSvc) and adds small shared helpers.
// Status letters in svc({st}): B = built and exercised by tools/tests7, P = partial (limit stated), K = black box (code complete; only a test that needs a browser, device or outside service remains; the limit text says exactly what to test).
export * from './b6.js';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
export const b7t = ctx => n => ctx.db.t('b7_' + n);
export const MINUTE = 60000,
  HOUR_MS = 3600000,
  DAY_MS = 86400000;
export const int = (v, d, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d;
};
export const round = (x, d = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);
export const mean = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0);
export const pct = (a, b, d = 1) => (b ? round((100 * a) / b, d) : null);
export const nairobi = ms => new Date(ms + 3 * 3600000);
export const clip = (s, n) =>
  String(s ?? '').length > n ? String(s).slice(0, n - 1) + '…' : String(s ?? '');
// CRC-32 (IEEE) used by the ZIP writer
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export const crc32 = buf => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
// minimal ZIP writer (deflate or store); files = [{name, data:Buffer|string, date?}]
export function zipBuild(files) {
  const parts = [],
    central = [];
  let off = 0;
  for (const f of files) {
    const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data));
    const name = Buffer.from(f.name);
    const comp = zlib.deflateRawSync(data);
    const useDef = comp.length < data.length;
    const body = useDef ? comp : data;
    const crc = crc32(data);
    const d = new Date(f.date || Date.now());
    const dosT = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
      dosD = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(useDef ? 8 : 0, 8);
    lh.writeUInt16LE(dosT, 10);
    lh.writeUInt16LE(dosD, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(body.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26);
    lh.writeUInt16LE(0, 28);
    parts.push(lh, name, body);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(useDef ? 8 : 0, 10);
    ch.writeUInt16LE(dosT, 12);
    ch.writeUInt16LE(dosD, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(body.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28);
    ch.writeUInt32LE(off, 42);
    central.push(ch, name);
    off += 30 + name.length + body.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
export const xmlEsc = s =>
  String(s ?? '').replace(
    /[<>&"']/g,
    c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c],
  );
export const b64u = b => Buffer.from(b).toString('base64url');
export const hmacHex = (k, s) => crypto.createHmac('sha256', k).update(s).digest('hex');
export const safeEq = (a, b) => {
  const x = Buffer.from(String(a)),
    y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
// token for a user row (used by drills that call this server over HTTP as a demo user)
export const tokenFor = (ctx, externalId) => {
  const u = ctx.db.t('users').find(x => x.externalId === externalId) || ctx.identity.ensure(externalId);
  return u ? ctx.auth.issue(u) : null;
};
export const selfCall = async (ctx, token, method, p, body, extra = {}) => {
  const t0 = Date.now();
  const res = await fetch('http://127.0.0.1:' + ctx.port + p, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      'x-nonce': crypto.randomBytes(8).toString('hex'),
      'x-ts': String(Date.now()),
      ...(extra.headers || {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let j = null;
  try {
    j = await res.json();
  } catch {}
  return { status: res.status, body: j, ms: Date.now() - t0 };
};
export const cohortStudentIds = (ctx, cohortId) =>
  ctx.kit.cohortUserIds(cohortId).filter(id => ctx.db.t('users').get(id)?.role === 'student');
export const sessionStart = s => s.actualStart || s.plannedStart;
export const needStaff = r => {
  if (!['trainer', 'admin'].includes(r.user.role)) throw new r.ctx.HttpError(403, 'staff_only');
};
export const quantile = (a, q) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y),
    p = (s.length - 1) * q,
    lo = Math.floor(p),
    hi = Math.ceil(p);
  return s[lo] + (s[hi] - s[lo]) * (p - lo);
};
// serialise a unit of work per key (prevents two runs of the same job overlapping)
export const once = (map, key) => {
  if (map.has(key)) return false;
  map.set(key, Date.now());
  return true;
};
// ---- drill helpers: a clearly named live class that is cancelled afterwards (cancelled classes are excluded from analytics)
export const drillGuard = ctx => {
  if (ctx.cfg.env === 'production' && process.env.LC_ALLOW_DRILLS !== '1')
    throw new ctx.HttpError(403, 'drills_disabled_in_production', {
      hint: 'Set LC_ALLOW_DRILLS=1 for a maintenance window',
    });
};
export const drillLive = (
  ctx,
  {
    cohortId = 'C2026-ICT',
    lead = 'TR001',
    students = [],
    policy = {},
    minutesAgo = 5,
    title = 'DRILL',
  } = {},
) => {
  const l = ctx.identity.ensure(lead);
  const co = ctx.portal.cohort(cohortId);
  const now = Date.now();
  const cls = ctx.db.t('classes').insert({
    title: title + ' ' + new Date(now).toISOString().slice(11, 19),
    description: 'synthetic drill, safe to ignore',
    drill: true,
    cohortId,
    courseId: co.course,
    unitId: co.unit,
    outcomes: [],
    tz: 'Africa/Nairobi',
    leadId: l.id,
    coIds: [],
    assessorIds: [],
    roomId: null,
    policy: ctx.classes.sanitizePolicy({ waitingRoom: 'off', ...policy }),
    timetableRef: null,
    createdBy: l.id,
  });
  const s = ctx.db.t('sessions').insert({
    classId: cls.id,
    seq: 1,
    plannedStart: now - minutesAgo * 60000,
    plannedEnd: now + 50 * 60000,
    actualStart: now - minutesAgo * 60000,
    actualEnd: null,
    status: 'live',
    substituteLeadId: null,
    drill: true,
  });
  const mem = (u, role) =>
    ctx.db.t('memberships').insert({
      sessionId: s.id,
      userId: u.id,
      role,
      state: 'active',
      displayName: u.name,
      admittedAt: now - 60000,
      joinedAt: now - 60000,
    });
  mem(l, 'lead');
  const sts = students.map(e => ctx.identity.ensure(e));
  sts.forEach(u => mem(u, 'student'));
  return { session: s, cls, lead: l, students: sts };
};
export const drillEnd = (ctx, sid) => {
  const s = ctx.db.t('sessions').get(sid);
  if (!s || ['cancelled', 'archived'].includes(s.status)) return;
  try {
    ctx.sm.transition(s, 'cancelled', { force: true, actor: 'drill', reason: 'drill_finished' });
  } catch {}
  for (const m of ctx.db.t('memberships').where(m => m.sessionId === sid && m.state !== 'left'))
    ctx.db.t('memberships').update(m.id, { state: 'left' });
};
export const checkRow = (check, expected, actual, pass) => ({
  check,
  expected: String(expected),
  actual: String(actual),
  pass: !!pass,
  result: pass ? 'pass' : 'FAIL',
});
export const drillCols = [
  { key: 'result', label: 'Result' },
  { key: 'check', label: 'Check' },
  { key: 'expected', label: 'Expected' },
  { key: 'actual', label: 'Actual' },
];
export const drillSummary = rows => {
  const f = rows.filter(r => !r.pass).length;
  return {
    rows,
    passed: rows.length - f,
    failed: f,
    verdict: f ? `${f} of ${rows.length} checks FAILED` : `All ${rows.length} checks passed`,
  };
};
export const saveDrill = (ctx, kind, r, out, ms) => {
  ctx.db
    .t('b7_drills')
    .insert({ kind, at: Date.now(), by: r.user.id, passed: out.passed, failed: out.failed, ms });
  ctx.log.audit(r, 'b7.drill.' + kind, { passed: out.passed, failed: out.failed, ms });
};
// ---- static front-end manifest (used by the offline shell, the deploy-version watcher and the ETag service)
import fs from 'node:fs';
import path from 'node:path';
export const frontendManifest = root => {
  const files = [];
  const walk = d => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const b = fs.readFileSync(p);
        files.push({
          path: '/' + path.relative(root, p).split(path.sep).join('/'),
          bytes: b.length,
          sha1: crypto.createHash('sha1').update(b).digest('hex').slice(0, 12),
        });
      }
    }
  };
  if (fs.existsSync(root)) walk(root);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return {
    version: crypto
      .createHash('sha1')
      .update(files.map(f => f.path + f.sha1).join('|'))
      .digest('hex')
      .slice(0, 12),
    files,
  };
};
// ---- response pipeline: lets small services transform a finished (non-streamed) HTTP response (ETag, compression) without fighting over res.end.
export const responsePipeline = ctx => {
  ctx.b7 = ctx.b7 || {};
  if (ctx.b7.pipe) return ctx.b7.pipe;
  const stages = [];
  ctx.server.prependListener('request', (req, res) => {
    const wh = res.writeHead.bind(res),
      we = res.end.bind(res),
      ww = res.write.bind(res),
      wf = res.flushHeaders?.bind(res);
    let status = 200,
      hdrs = {},
      passthrough = false,
      captured = false;
    const flushNow = () => {
      if (passthrough) return;
      passthrough = true;
      for (const [k, v] of Object.entries(hdrs)) res.setHeader(k, v);
      wh(status);
    };
    res.writeHead = (s, a, b) => {
      if (passthrough) return wh(s, a, b);
      status = s;
      const h = typeof a === 'object' && a && !Array.isArray(a) ? a : typeof b === 'object' ? b : {};
      hdrs = { ...hdrs, ...h };
      captured = true;
      return res;
    };
    res.write = (...a) => {
      if (!passthrough) {
        if (!captured && !res.headersSent) {
          status = res.statusCode || 200;
        }
        flushNow();
      }
      return ww(...a);
    };
    if (wf)
      res.flushHeaders = () => {
        if (!passthrough) {
          status = captured ? status : res.statusCode || 200;
          flushNow();
        }
        return wf();
      };
    res.end = (chunk, enc, cb) => {
      if (passthrough || res.headersSent) return we(chunk, enc, cb);
      if (typeof chunk === 'function') {
        cb = chunk;
        chunk = undefined;
      }
      if (!captured) status = res.statusCode || 200;
      let o = {
        status,
        headers: { ...hdrs },
        body:
          chunk === undefined || chunk === null
            ? Buffer.alloc(0)
            : Buffer.isBuffer(chunk)
              ? chunk
              : Buffer.from(String(chunk), typeof enc === 'string' ? enc : 'utf8'),
      };
      const lower = h => Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), v]));
      for (const [k, v] of Object.entries(res.getHeaders())) if (!(k in lower(o.headers))) o.headers[k] = v;
      o.headers = lower(o.headers);
      for (const s of stages) {
        try {
          o = s.fn(req, res, o) || o;
        } catch {}
      }
      delete o.headers['content-length'];
      for (const [k, v] of Object.entries(o.headers)) res.setHeader(k, v);
      if (o.status !== 304 && o.status !== 204 && req.method !== 'HEAD')
        res.setHeader('content-length', o.body.length);
      passthrough = true;
      wh(o.status);
      return we(
        req.method === 'HEAD' || o.status === 304 || o.status === 204 ? undefined : o.body,
        undefined,
        cb,
      );
    };
  });
  ctx.b7.pipe = {
    use: (order, fn) => {
      stages.push({ order, fn });
      stages.sort((a, b) => a.order - b.order);
    },
  };
  return ctx.b7.pipe;
};
// CSV from an array of arrays (first row = header), using the kit’s cell escaping (formula-injection safe)
import { csvCell } from '../core/kit.js';
export const csvRows = a => a.map(r => r.map(csvCell).join(',')).join('\n');
