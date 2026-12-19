// Batch-9 helpers (NOT a feature). Re-exports the batch-8 helpers and adds the b9 table prefix, a drill builder and cohort/student scoping helpers.
// Status letters in svc({st}) / rpt({st}): B = built and exercised by tools/tests9, P = partial (limit stated), K = black box (code complete; only a test that needs a browser, device or outside service remains).
export * from './b8.js';
export * from './b8a.js';
import crypto from 'node:crypto';
import {
  svc,
  act,
  drillGuard,
  checkRow,
  drillCols,
  drillSummary,
  saveDrill,
  csvRows,
  mine,
  lp,
  round,
  clamp,
  STAFF,
} from './b8.js';
export const b9t = ctx => n => ctx.db.t('b9_' + n);
export const esc = s =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const q = (r, name, def, lo, hi) => clamp(r.query?.[name], def, lo, hi);
export const sum = a => a.reduce((x, y) => x + y, 0);
export const avg = a => (a.length ? sum(a) / a.length : 0);
export const sd = a => {
  if (a.length < 2) return 0;
  const m = avg(a);
  return Math.sqrt(sum(a.map(x => (x - m) ** 2)) / (a.length - 1));
};
export const pctOf = (a, b, d = 1) => (b ? round((100 * a) / b, d) : null);
export const sha = s => crypto.createHash('sha256').update(s).digest('hex');
// cohorts the caller may look at (admin: every cohort that has a class; trainer: cohorts they teach)
export const cohortsOf = (ctx, r) => [
  ...new Set(
    ctx.db
      .t('classes')
      .where(
        c =>
          !c.drill &&
          (r.user.role === 'admin' ||
            c.leadId === r.user.id ||
            c.coIds?.includes(r.user.id) ||
            c.assessorIds?.includes(r.user.id)),
      )
      .map(c => c.cohortId),
  ),
];
export const needCohortId = (ctx, r, id = r.query?.cohortId) => {
  if (!id || !ctx.portal.cohort(id)) throw new ctx.HttpError(400, 'unknown_cohortId');
  ctx.kit.needCohort(r, id);
  return id;
};
export const endedOf = (ctx, o = {}) => ctx.kit.endedSessions(o).filter(s => !ctx.kit.cls(s)?.drill);
export const startOf = s => s.actualStart || s.plannedStart;
export const endOf = s => s.actualEnd || s.plannedEnd;
export const nameOf = (ctx, id) => ctx.kit.userName(id);
// students (users with role student) of a cohort
export const studentsOf = (ctx, cohortId) =>
  ctx.kit.cohortUserIds(cohortId).filter(id => ctx.db.t('users').get(id)?.role === 'student');
// a student-only report: resolves the calling student; staff may pass ?studentId= to look at one student they may see
export const subject = (ctx, r) => {
  if (r.user.role === 'student') return r.user;
  const id = r.query?.studentId;
  const u = id && ctx.db.t('users').get(id);
  if (!u || u.role !== 'student') throw new ctx.HttpError(400, 'studentId_required');
  if (r.user.role !== 'admin') {
    const ok = cohortsOf(ctx, r).some(c => studentsOf(ctx, c).includes(u.id));
    if (!ok) throw new ctx.HttpError(403, 'not_your_student');
  }
  return u;
};
export const cohortOfStudent = (ctx, u) => {
  for (const c of new Set(
    ctx.db
      .t('classes')
      .all()
      .map(c => c.cohortId),
  ))
    if (ctx.portal.isEnrolled(u.externalId, c)) return c;
  return null;
};
export const csvOut = (ctx, r, name, head, rows) => {
  const body = csvRows([head, ...rows]);
  const hash = sha(body);
  ctx.kit.audit(
    'report.exported',
    { report: name, sha256: hash },
    { actorId: r.user.id, actorRole: r.user.role },
  );
  return {
    __raw: {
      body,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${name}"`,
        'x-content-sha256': hash,
      },
    },
  };
};
export const textOut = (name, body, type = 'text/plain; charset=utf-8') => ({
  __raw: {
    body,
    headers: {
      'content-type': type,
      'content-disposition': `attachment; filename="${name}"`,
      'x-content-sha256': sha(body),
    },
  },
});
export const fmtMin = ms => Math.round(ms / 60000);
export const dowName = ms => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][lp(ms).wd];
// Drill service: one POST action that runs `run(ctx, r, chk)` and reports pass/fail rows. noGuard = read-only scan that may run in production.
export const drillSvc = o =>
  svc({
    id: o.id,
    code: o.code,
    st: o.st,
    limit: o.limit,
    closes: o.closes,
    group: o.group || 'proof9',
    order: o.order,
    who: ['admin'],
    name: o.name,
    summary: o.summary,
    actions: [
      act(
        'run',
        o.label || 'Run',
        'POST',
        o.path,
        { type: 'table', rows: 'rows', cols: drillCols, note: 'verdict' },
        {
          who: ['admin'],
          confirm: o.noGuard
            ? undefined
            : o.confirm ||
              'Run this drill? It creates a clearly named synthetic class that is cancelled afterwards.',
        },
      ),
    ],
    init(ctx) {
      o.init?.(ctx);
      ctx.route('POST', o.path, { need: 'admin' }, async r => {
        if (!o.noGuard) drillGuard(ctx);
        const t0 = Date.now();
        const rows = [];
        const chk = (c, e, a, p) => rows.push(checkRow(c, e, a, p));
        try {
          await o.run(ctx, r, chk);
        } catch (e) {
          chk(
            'drill finished without an exception',
            'no exception',
            String(e.stack || e.message || e)
              .split('\n')[0]
              .slice(0, 180),
            false,
          );
        }
        const out = drillSummary(rows);
        saveDrill(ctx, o.code, r, out, Date.now() - t0);
        return out;
      });
    },
  });
export { STAFF, mine };
export { stats } from '../core/kit.js';
// Table + CSV service: build(ctx, r) -> { head: [...], rows: [[...]], summary }. The table view maps rows to the declared cols; the .csv route returns the same data with a SHA-256 header and a ledger entry.
import { multi, sget } from './b8.js';
export const exportSvc = o =>
  multi({
    id: o.id,
    code: o.code,
    st: o.st,
    limit: o.limit,
    group: o.group || 'report9',
    order: o.order,
    who: o.who || STAFF,
    name: o.name,
    summary: o.summary,
    actions: [
      sget(
        'View',
        o.path,
        { type: 'table', rows: 'rows', cols: o.cols, note: 'summary' },
        { fields: o.fields || [], auto: !(o.fields || []).length, who: o.who || STAFF },
      ),
      sget(
        'Download CSV',
        o.path + '.csv',
        { type: 'download', file: o.file || o.id + '.csv' },
        { fields: o.fields || [], who: o.who || STAFF },
      ),
    ],
    routes(ctx) {
      const R = { need: 'any', roles: o.who || STAFF };
      const keys = o.cols.map(c => c.key);
      ctx.route('GET', o.path, R, r => {
        const b = o.build(ctx, r);
        return {
          rows: b.rows
            .slice(0, 500)
            .map((x, i) => (b.view ? b.view[i] : Object.fromEntries(keys.map((k, j) => [k, x[j]])))),
          total: b.rows.length,
          summary: b.summary || `${b.rows.length} row(s).`,
        };
      });
      ctx.route('GET', o.path + '.csv', R, r => {
        const b = o.build(ctx, r);
        return csvOut(ctx, r, o.file || o.id + '.csv', b.head, b.rows);
      });
    },
  });
// Document service (HTML or text download) with a small JSON preview: build(ctx, r) -> { body, type?, file, summary }
export const docSvc = o =>
  multi({
    id: o.id,
    code: o.code,
    st: o.st,
    limit: o.limit,
    group: o.group || 'report9',
    order: o.order,
    who: o.who || STAFF,
    name: o.name,
    summary: o.summary,
    actions: [
      sget(
        'Preview',
        o.path,
        { type: 'kv', path: 'result' },
        { fields: o.fields || [], auto: !(o.fields || []).length, who: o.who || STAFF },
      ),
      sget(
        'Download',
        o.path + '/file',
        { type: 'download', file: o.file || o.id + '.html' },
        { fields: o.fields || [], who: o.who || STAFF },
      ),
    ],
    routes(ctx) {
      const R = { need: 'any', roles: o.who || STAFF };
      ctx.route('GET', o.path, R, r => {
        const b = o.build(ctx, r);
        return {
          result: {
            bytes: Buffer.byteLength(b.body),
            sha256: sha(b.body),
            summary: b.summary,
            ...(b.facts || {}),
          },
        };
      });
      ctx.route('GET', o.path + '/file', R, r => {
        const b = o.build(ctx, r);
        ctx.kit.audit(
          'report.exported',
          { report: o.id, sha256: sha(b.body) },
          { actorId: r.user.id, actorRole: r.user.role },
        );
        return textOut(b.file || o.file || o.id + '.html', b.body, b.type || 'text/html; charset=utf-8');
      });
    },
  });
export { csvCell } from '../core/kit.js';
// ---- drill helpers shared by the proof9 group
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
export {
  drillLive,
  drillEnd,
  tokenFor,
  selfCall,
  checkRow,
  drillCols,
  drillSummary,
  saveDrill,
  drillGuard,
  csvRows,
} from './b8.js';
const DISK_DEF = { warnPct: 15, criticalPct: 5, blockRecordings: true };
// run fn with the disk-space guard's recording block switched off (restored afterwards)
export const diskGuardOff = async (ctx, fn) => {
  const c = ctx.kit.cfg('disk-space-guard', DISK_DEF);
  const prev = c.get();
  c.set({ blockRecordings: false });
  try {
    return await fn();
  } finally {
    c.set(prev);
  }
};
export const putChunk = (ctx, tok, sid, rid, n, buf) =>
  fetch(`http://127.0.0.1:${ctx.port}/api/v1/sessions/${sid}/recordings/${rid}/chunks/${n}`, {
    method: 'PUT',
    headers: {
      authorization: 'Bearer ' + tok,
      'content-type': 'application/octet-stream',
      'x-nonce': crypto.randomBytes(8).toString('hex'),
      'x-ts': String(Date.now()),
    },
    body: buf,
  });
export const copyDir = (a, b, skip = []) => {
  fs.mkdirSync(b, { recursive: true });
  for (const e of fs.readdirSync(a, { withFileTypes: true })) {
    if (skip.includes(e.name)) continue;
    const s = path.join(a, e.name),
      d = path.join(b, e.name);
    if (e.isDirectory()) copyDir(s, d, skip);
    else fs.copyFileSync(s, d);
  }
};
const ISOLATE = [
  'LC_ANCHOR_DIR',
  'LC_WITNESS_DIR',
  'LC_ANCHOR_MIRROR',
  'LC_BACKUP_COPY_DIR',
  'LC_PORTAL_WEBHOOK',
  'LC_SMTP_HOST',
  'LC_PORTAL_URL',
  'LC_PORTAL_KEY',
  'LC_ALERT_WEBHOOK',
  'LC_TLS_CERT',
  'LC_TLS_KEY',
];
// start a second server process on a data directory; resolves { port, services, stop() } or { error }
export const childOn = async (ctx, dir, extra = {}) => {
  const env = {
    ...process.env,
    ...extra,
    LC_DATA_DIR: dir,
    PORT: '0',
    LC_ENV: 'rehearsal',
    LC_LOGIN_RATE: '1000',
  };
  for (const k of ISOLATE) delete env[k];
  const child = spawn(process.execPath, [path.join(ctx.cfg.root, 'server.js')], {
    env,
    cwd: ctx.cfg.root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '',
    err = '';
  child.stdout.on('data', d => {
    out += d;
  });
  child.stderr.on('data', d => {
    err += d;
  });
  const m = await new Promise(ok => {
    const t = setTimeout(() => ok(null), 45000);
    const iv = setInterval(() => {
      const x = /services=(\d+) features=(\d+)/.exec(out);
      if (x) {
        clearTimeout(t);
        clearInterval(iv);
        ok(x);
      }
    }, 200);
    child.on('exit', () => {
      clearTimeout(t);
      clearInterval(iv);
      ok(/services=(\d+) features=(\d+)/.exec(out));
    });
  });
  const stop = () =>
    new Promise(ok => {
      const t = setTimeout(() => {
        child.kill('SIGKILL');
        ok();
      }, 8000);
      child.on('exit', () => {
        clearTimeout(t);
        ok();
      });
      child.kill('SIGTERM');
    });
  if (!m) {
    await stop();
    return { error: (err || out).slice(0, 200) || 'did not start' };
  }
  return { port: /localhost:(\d+)/.exec(out)?.[1], services: +m[1], stop };
};
