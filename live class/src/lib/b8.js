// Batch-8 helpers (NOT a feature). Re-exports the batch-7 helpers (svc/get/act/tbl/kv/F/autoSvc/b7t/...) and adds the b8 table prefix.
// Status letters in svc({st}) / autoSvc({st}): B = built and exercised by tools/tests8, P = partial (limit stated), K = black box (code complete; only a test that needs a device or outside service remains).
export * from './b7.js';
export const b8t = ctx => n => ctx.db.t('b8_' + n);
import { svc as _svc, get as _get, autoSvc as _auto, round } from './b7.js';
export const STAFF = ['trainer', 'admin'];
// Report/decision service with one GET action. o = {id, code, group, order, name, summary, path, fields, cols|render, run(ctx, r), who, need, scope, st, limit, label}
export const rpt = o =>
  _svc({
    id: o.id,
    code: o.code,
    group: o.group,
    order: o.order,
    who: o.who || STAFF,
    scope: o.scope,
    st: o.st,
    limit: o.limit,
    name: o.name,
    summary: o.summary,
    closes: o.closes,
    live: o.live,
    liveGlobal: o.liveGlobal,
    actions: [
      _get(
        o.label || 'Run',
        o.path,
        o.render || { type: 'table', rows: 'rows', cols: o.cols, note: 'summary' },
        { auto: o.auto ?? !(o.fields || []).length, fields: o.fields || [], who: o.who || STAFF },
      ),
    ],
    init(ctx) {
      o.init?.(ctx);
      ctx.route('GET', o.path, o.need || { need: 'any', roles: o.who || STAFF }, r => o.run(ctx, r));
    },
  });
// Service with several actions/routes: o.actions = array of act()/get() ; o.routes(ctx) registers them
export const multi = o =>
  _svc({
    id: o.id,
    code: o.code,
    group: o.group,
    order: o.order,
    who: o.who || STAFF,
    scope: o.scope,
    st: o.st,
    limit: o.limit,
    name: o.name,
    summary: o.summary,
    closes: o.closes,
    live: o.live,
    liveGlobal: o.liveGlobal,
    actions: o.actions,
    init: o.routes,
  });
export const asvc = _auto;
export const sget = _get;
export const stf = r => {
  if (!STAFF.includes(r.user.role)) throw new Error('forbidden');
};
export const bad = (ctx, code, status = 400) => new ctx.HttpError(status, code);
export const clamp = (v, d, lo, hi) => {
  const n = Number(v);
  return Number.isFinite(n) && v !== '' && v != null ? Math.max(lo, Math.min(hi, n)) : d;
};
export const NAIROBI = 'Africa/Nairobi';
export const lp = ms => {
  const d = new Date(ms + 3 * 3600000);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    wd: d.getUTCDay(),
    hh: d.getUTCHours(),
    mm: d.getUTCMinutes(),
    key: d.toISOString().slice(0, 10),
    min: d.getUTCHours() * 60 + d.getUTCMinutes(),
  };
};
export const isoWeek = ms => {
  const d = new Date(lp(ms).key + 'T00:00:00Z');
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return `${d.getUTCFullYear()}-W${String(Math.ceil(((d - y0) / 86400000 + 1) / 7)).padStart(2, '0')}`;
};
// live (non-cancelled) sessions with their class, optionally in a window
export const sessionsIn = (ctx, from, to, f = () => true) =>
  ctx.kit
    .sessionsWhere(
      (s, c) =>
        !['cancelled', 'archived'].includes(s.status) &&
        s.plannedEnd > from &&
        s.plannedStart < to &&
        f(s, c),
    )
    .sort((a, b) => a.plannedStart - b.plannedStart);
export const hrs = ms => Math.round(ms / 36000) / 100;
export const gini = a => {
  const s = a.filter(x => x >= 0).sort((x, y) => x - y),
    n = s.length,
    t = s.reduce((x, y) => x + y, 0);
  if (!n || !t) return 0;
  let c = 0;
  s.forEach((v, i) => {
    c += (2 * (i + 1) - n - 1) * v;
  });
  return round(c / (n * t), 3);
};
export const mine = (ctx, r, s) => r.user.role === 'admin' || ctx.kit.staffIdsOf(s).includes(r.user.id);
export const nowOf = r => {
  const f = Number(r.query?.from);
  return Number.isFinite(f) && f > 0 ? f : Date.now();
};
// rpt + an automation: every `everyMs` the same computation runs with defaults as the system and raises ONE deduplicated admin alert when it finds something.
export const watched = o => {
  const base = rpt(o);
  const init = base.init;
  base.init = ctx => {
    init(ctx);
    ctx.kit.every(
      o.id,
      o.everyMs || 1800000,
      async () => {
        const res = o.run(ctx, { user: { role: 'admin', id: 'system' }, query: {}, system: true });
        const n = (res.rows || []).length;
        if (n && o.alert)
          ctx.kit.alert({
            kind: o.alert,
            key: o.id + ':' + n,
            severity: o.sev || 'warn',
            text: `${o.name.split(':')[0]}: ${n} finding(s)`,
            ttlMs: 6 * 3600000,
          });
        return { findings: n };
      },
      { title: o.name.split(':')[0] },
    );
  };
  base.ui.automatic = true;
  return base;
};
// Moves one session exactly like POST /sessions/:sid/reschedule (clash check, history row, update, audit, bus event so the roster is told). Throws 409 on clash.
export const moveSession = (ctx, r, s, start, end, reason) => {
  const c = ctx.kit.cls(s);
  const conflicts = ctx.conflicts.find({
    leadId: s.substituteLeadId || c.leadId,
    coIds: c.coIds,
    cohortId: c.cohortId,
    roomId: c.roomId,
    start,
    end,
    exclude: s.id,
  });
  if (conflicts.length) throw new ctx.HttpError(409, 'schedule_conflict', { conflicts });
  ctx.db.t('schedule_history').insert({
    sessionId: s.id,
    fromStart: s.plannedStart,
    fromEnd: s.plannedEnd,
    toStart: start,
    toEnd: end,
    reason,
    actor: r.user.id,
    ts: Date.now(),
  });
  ctx.db
    .t('sessions')
    .update(s.id, { plannedStart: start, plannedEnd: end, status: 'scheduled', reminded: [] });
  ctx.log.audit(r, 'session.rescheduled', { fromStart: s.plannedStart, toStart: start, reason }, s.id);
  ctx.bus.emit('session.rescheduled', { session: ctx.db.t('sessions').get(s.id), reason });
  return ctx.db.t('sessions').get(s.id);
};
export const clashesOf = (ctx, s, start, end) => {
  const c = ctx.kit.cls(s);
  return ctx.conflicts.find({
    leadId: s.substituteLeadId || c.leadId,
    coIds: c.coIds,
    cohortId: c.cohortId,
    roomId: c.roomId,
    start,
    end,
    exclude: s.id,
  });
};
export const ipOf = r =>
  (process.env.LC_TRUST_PROXY === '1' &&
    String(r.headers?.['x-forwarded-for'] || '')
      .split(',')[0]
      .trim()) ||
  String(r.ip || '').replace(/^::ffff:/, '') ||
  'unknown';
export const ADMIN = { need: 'admin' };
export const prefGet = (ctx, feature, uid, def) => ({
  ...def,
  ...(ctx.db.t('kv').get('b8pref:' + feature + ':' + uid)?.v || {}),
});
export const prefSet = (ctx, feature, uid, v) => {
  const id = 'b8pref:' + feature + ':' + uid,
    K = ctx.db.t('kv');
  if (K.get(id)) K.update(id, { v });
  else K.insert({ id, v });
  return v;
};
