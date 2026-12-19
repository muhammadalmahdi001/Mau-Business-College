// Batch-4 helpers (NOT a feature): service builder, UI action builders and shared read-only data helpers. Every B4 service is still one file = one code = one route set.
export const svc = o => ({
  id: o.id,
  order: o.order ?? 200,
  group: o.group,
  codes: { [o.code]: [o.st || 'B', o.name, ...(o.limit ? [o.limit] : [])] },
  closes: o.closes,
  ui: {
    scope: o.scope || 'global',
    who: o.who || ['trainer', 'admin'],
    title: o.title || o.name.split(':')[0],
    summary: o.summary,
    automatic: !!o.auto,
    live: o.live,
    liveGlobal: o.liveGlobal,
    actions: o.actions,
  },
  init: o.init,
});
const col = c => {
  const [key, label, fmt] = c.split('|');
  return fmt ? { key, label, fmt } : { key, label };
};
export const tbl = (rows, ...cols) => ({ type: 'table', rows, cols: cols.map(col) });
export const kv = (path, o = {}) => ({ type: 'kv', path, ...o });
export const act = (id, label, method, path, render, o = {}) => ({
  id,
  label,
  method,
  path,
  fields: o.fields || [],
  render,
  ...(o.who ? { who: o.who } : {}),
  ...(o.auto ? { auto: true } : {}),
  ...(o.confirm ? { confirm: o.confirm } : {}),
});
export const get = (label, path, render, o = {}) => act(o.id || 'run', label, 'GET', path, render, o);
export const F = {
  cohort: (o = {}) => ({ name: 'cohortId', label: 'Cohort', ref: 'cohorts', ...o }),
  num: (name, label, def, o = {}) => ({ name, label, type: 'number', default: def, optional: true, ...o }),
  text: (name, label, o = {}) => ({ name, label, type: 'text', optional: true, ...o }),
  sel: (name, label, options, def, o = {}) => ({
    name,
    label,
    type: 'select',
    options,
    default: def,
    optional: true,
    ...o,
  }),
  bool: (name, label, def = false) => ({ name, label, type: 'checkbox', default: def, optional: true }),
};
export const staffRel = rel => ['lead', 'co', 'admin'].includes(rel);
// shared data helpers bound to a ctx (call inside init)
export function lib(ctx) {
  const T = n => ctx.db.t(n);
  const { stats } = ctx.kit;
  const D = {};
  D.students = cohortId =>
    ctx.kit.cohortUserIds(cohortId).filter(id => T('users').get(id)?.role === 'student');
  // user -> {n, pct} average of submitted quiz percentages over a set of sessions
  D.quizPct = sessionIds => {
    const set = new Set(sessionIds);
    const by = new Map();
    for (const a of T('quiz_attempts').where(a => a.submittedAt && set.has(a.sessionId) && a.max > 0)) {
      const x = by.get(a.userId) || { n: 0, sum: 0 };
      x.n++;
      x.sum += (100 * a.score) / a.max;
      by.set(a.userId, x);
    }
    const out = new Map();
    for (const [u, x] of by) out.set(u, { n: x.n, pct: stats.round(x.sum / x.n, 1) });
    return out;
  };
  // user -> number of public interactions in a session (chat, poll answers, questions, reactions/hands from the activity engine)
  D.interactions = sid => {
    const by = new Map();
    const add = (u, k = 1) => by.set(u, (by.get(u) || 0) + k);
    for (const c of T('chat').where(
      c => c.sessionId === sid && !c.deleted && c.kind === 'msg' && c.role === 'student',
    ))
      add(c.userId);
    for (const p of T('poll_responses').where(p => p.sessionId === sid)) if (p.userId) add(p.userId);
    for (const q of T('questions').where(q => q.sessionId === sid)) add(q.userId);
    const act = ctx.b3?.activity;
    if (act)
      for (const m of ctx.kit.membersOf(sid, m => m.role === 'student')) {
        const a = act.of(sid, m.userId);
        if (a.reactions || a.hands) add(m.userId, (a.reactions || 0) + (a.hands || 0));
      }
    return by;
  };
  D.endedOf = (cohortId, o = {}) => ctx.kit.endedSessions({ cohortId, ...o });
  D.attended = st => ctx.kit.ATTENDED.includes(st);
  D.counted = st => ctx.kit.COUNTED.includes(st);
  D.sessionStart = s => s.actualStart || s.plannedStart;
  D.cohortOf = s => ctx.kit.cls(s)?.cohortId;
  D.isStudent = r => r.user.role === 'student';
  D.staffOnly = r => ctx.kit.need(['trainer', 'admin'].includes(r.user.role), 403, 'staff_only');
  D.int = (v, d, lo, hi) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, Math.round(n))) : d;
  };
  D.num = (v, d, lo, hi) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d;
  };
  D.dur = s => (s.actualStart && s.actualEnd ? s.actualEnd - s.actualStart : null);
  D.visibleCohorts = user => {
    const set = new Set();
    for (const c of T('classes').all()) if (ctx.kit.canSeeCohort(user, c.cohortId)) set.add(c.cohortId);
    return [...set];
  };
  D.pairs = a => {
    const o = [];
    for (let i = 0; i < a.length; i++) for (let j = i + 1; j < a.length; j++) o.push([a[i], a[j]]);
    return o;
  };
  D.lev = (a, b) => {
    if (a === b) return 0;
    const m = a.length,
      n = b.length;
    if (!m || !n) return Math.max(m, n);
    let p = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const c = [i];
      for (let j = 1; j <= n; j++)
        c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = c;
    }
    return p[n];
  };
  return D;
}
