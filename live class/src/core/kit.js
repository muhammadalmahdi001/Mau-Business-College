// Shared helpers for Batch 3 services. Pure functions + a small context-bound toolkit (ctx.kit). Not a feature: no routes here.
export const MIN = 60000,
  HOUR = 3600000,
  DAY = 86400000;

export const stats = {
  sum: a => a.reduce((x, y) => x + y, 0),
  mean: a => (a.length ? stats.sum(a) / a.length : 0),
  median: a => stats.quantile(a, 0.5),
  quantile(a, q) {
    if (!a.length) return 0;
    const s = [...a].sort((x, y) => x - y);
    const p = (s.length - 1) * q,
      lo = Math.floor(p),
      hi = Math.ceil(p);
    return s[lo] + (s[hi] - s[lo]) * (p - lo);
  },
  variance(a) {
    if (a.length < 2) return 0;
    const m = stats.mean(a);
    return stats.sum(a.map(x => (x - m) ** 2)) / (a.length - 1);
  },
  stdev: a => Math.sqrt(stats.variance(a)),
  pearson(x, y) {
    const n = Math.min(x.length, y.length);
    if (n < 3) return null;
    const mx = stats.mean(x.slice(0, n)),
      my = stats.mean(y.slice(0, n));
    let nu = 0,
      dx = 0,
      dy = 0;
    for (let i = 0; i < n; i++) {
      nu += (x[i] - mx) * (y[i] - my);
      dx += (x[i] - mx) ** 2;
      dy += (y[i] - my) ** 2;
    }
    return dx && dy ? nu / Math.sqrt(dx * dy) : null;
  },
  gini(a) {
    const s = [...a].filter(x => x >= 0).sort((x, y) => x - y),
      n = s.length,
      t = stats.sum(s);
    if (!n || !t) return 0;
    let c = 0;
    s.forEach((v, i) => {
      c += (2 * (i + 1) - n - 1) * v;
    });
    return c / (n * t);
  },
  round: (x, d = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null),
  pct: (a, b, d = 1) => (b ? stats.round((100 * a) / b, d) : null),
  // simple exponential smoothing; returns {level, forecast}
  ses(series, alpha = 0.4) {
    if (!series.length) return { level: 0 };
    let l = series[0];
    for (let i = 1; i < series.length; i++) l = alpha * series[i] + (1 - alpha) * l;
    return { level: l };
  },
  linreg(xs, ys) {
    const n = xs.length;
    if (n < 2) return null;
    const mx = stats.mean(xs),
      my = stats.mean(ys);
    let nu = 0,
      de = 0;
    for (let i = 0; i < n; i++) {
      nu += (xs[i] - mx) * (ys[i] - my);
      de += (xs[i] - mx) ** 2;
    }
    if (!de) return null;
    const slope = nu / de;
    return { slope, intercept: my - slope * mx };
  },
};

const STOP = new Set(
  'a about above after again all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its just me more most my no nor not now of off on once only or other our out over own same she should so some such than that the their them then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yes ok okay lol please sir madam teacher thanks thank'.split(
    ' ',
  ),
);
export const text = {
  STOP,
  tokens: (s, keepStop = false) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
      .split(/\s+/)
      .filter(w => w.length > 1 && (keepStop || !STOP.has(w))),
  sentences: s =>
    String(s || '')
      .replace(/\s+/g, ' ')
      .match(/[^.!?]+[.!?]*/g)
      ?.map(x => x.trim())
      .filter(x => x.length > 3) || [],
  jaccard(a, b) {
    const A = new Set(a),
      B = new Set(b);
    if (!A.size && !B.size) return 1;
    let i = 0;
    for (const x of A) if (B.has(x)) i++;
    return i / (A.size + B.size - i);
  },
  freq(tokens) {
    const m = new Map();
    for (const t of tokens) m.set(t, (m.get(t) || 0) + 1);
    return m;
  },
  top(m, n = 10) {
    return [...m.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n);
  },
  cap: (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s)),
};

export const tz = {
  parts(ts, zone = 'Africa/Nairobi') {
    const f = new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
    }).formatToParts(new Date(ts));
    const o = {};
    for (const p of f) o[p.type] = p.value;
    return {
      y: +o.year,
      m: +o.month,
      d: +o.day,
      hh: +o.hour,
      mm: +o.minute,
      wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(o.weekday),
    };
  },
  dayKey(ts, zone) {
    const p = tz.parts(ts, zone);
    return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
  },
  // ISO-8601 week key (YYYY-Www) of the local calendar date
  weekKey(ts, zone) {
    const p = tz.parts(ts, zone);
    const d = new Date(Date.UTC(p.y, p.m - 1, p.d));
    const day = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - day);
    const y0 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return `${d.getUTCFullYear()}-W${String(Math.ceil(((d - y0) / DAY + 1) / 7)).padStart(2, '0')}`;
  },
  hhmm: (ts, zone) => {
    const p = tz.parts(ts, zone);
    return `${String(p.hh).padStart(2, '0')}:${String(p.mm).padStart(2, '0')}`;
  },
  WD: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};

export const csvCell = v => {
  let s = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export const toCsv = (rows, cols) =>
  [cols.join(','), ...rows.map(r => cols.map(c => csvCell(r[c])).join(','))].join('\n');

// Declarative UI for an autonomous service: a status action (what it did / would do) and, for admins, a settings action derived from the defaults.
export const autoUi = (id, o) => ({
  scope: 'global',
  who: o.who || ['trainer', 'admin'],
  automatic: true,
  title: o.title,
  summary: o.summary,
  live: o.live,
  actions: [
    {
      id: 'status',
      label: o.statusLabel || 'Status and last run',
      method: 'GET',
      path: `/api/v1/b3/auto/${id}/status`,
      fields: o.statusFields || [],
      auto: !o.statusFields,
      render: o.rows
        ? { type: 'table', rows: o.rows, cols: o.cols, empty: o.empty }
        : { type: 'kv', path: 'automation' },
    },
    ...(o.def
      ? [
          {
            id: 'cfg',
            label: 'Settings',
            who: ['admin'],
            method: 'PUT',
            path: `/api/v1/b3/auto/${id}/config`,
            fields: Object.entries(o.def).map(([name, v]) => ({
              name,
              label: (o.labels && o.labels[name]) || name,
              type: typeof v === 'boolean' ? 'checkbox' : typeof v === 'number' ? 'number' : 'text',
              default: v,
              optional: true,
            })),
            render: { type: 'kv', path: 'config' },
          },
        ]
      : []),
    ...(o.extra || []),
  ],
});

export function makeKit(ctx) {
  const T = n => ctx.db.t(n);
  const kit = { MIN, HOUR, DAY, stats, text, tz, toCsv, csvCell, t: T };
  ctx.b3 = {}; // capability namespace: a service may publish ctx.b3.<name> for others to use (guard with optional chaining)
  kit.now = () => Date.now();
  kit.user = id => T('users').get(id);
  kit.userName = id => T('users').get(id)?.name || id;
  kit.cls = s => T('classes').get(s.classId);
  kit.session = sid => {
    const s = T('sessions').get(sid);
    if (!s) throw new ctx.HttpError(404, 'session_not_found');
    return s;
  };
  kit.klass = cid => {
    const c = T('classes').get(cid);
    if (!c) throw new ctx.HttpError(404, 'class_not_found');
    return c;
  };
  kit.leadIdOf = s => s.substituteLeadId || kit.cls(s)?.leadId;
  kit.staffIdsOf = s => {
    const c = kit.cls(s);
    return [...new Set([kit.leadIdOf(s), ...(c?.coIds || []), ...(c?.assessorIds || [])].filter(Boolean))];
  };
  kit.adminIds = () =>
    T('users')
      .where(u => u.role === 'admin' && u.active)
      .map(u => u.id);
  kit.cohortUserIds = cohortId =>
    ctx.portal
      .cohortMembers(cohortId)
      .map(x => ctx.identity.ensure(x)?.id)
      .filter(Boolean);
  kit.rosterOf = s => {
    const c = kit.cls(s);
    return [
      ...new Set([
        ...(c ? kit.cohortUserIds(c.cohortId) : []),
        ...T('memberships')
          .where(m => m.sessionId === s.id && m.role === 'student')
          .map(m => m.userId),
      ]),
    ];
  };
  kit.membersOf = (sid, f) => T('memberships').where(m => m.sessionId === sid && (!f || f(m)));
  kit.sessionsWhere = f =>
    T('sessions').where(s => {
      const c = kit.cls(s);
      return c && f(s, c);
    });
  kit.endedSessions = (o = {}) =>
    kit
      .sessionsWhere((s, c) =>
        s.status === 'ended' || s.status === 'archived'
          ? (!o.cohortId || c.cohortId === o.cohortId) &&
            (!o.leadId || kit.leadIdOf(s) === o.leadId) &&
            (!o.since || (s.actualStart || s.plannedStart) >= o.since) &&
            (!o.until || (s.actualStart || s.plannedStart) <= o.until)
          : false,
      )
      .sort((a, b) => (a.actualStart || a.plannedStart) - (b.actualStart || b.plannedStart));
  kit.statusOf = a => ctx.attendanceStatus?.effective(a) || a.technicalStatus || 'pending_review';
  kit.attendanceOf = sid => T('attendance').where(a => a.sessionId === sid);
  kit.sessionBrief = s => {
    const c = kit.cls(s);
    return {
      id: s.id,
      title: c?.title,
      cohortId: c?.cohortId,
      status: s.status,
      plannedStart: s.plannedStart,
      plannedEnd: s.plannedEnd,
      actualStart: s.actualStart,
      actualEnd: s.actualEnd,
    };
  };
  kit.visibleSessions = user => ctx.views.forUser(user);
  kit.relationOf = (user, sid) => {
    const s = T('sessions').get(sid);
    if (!s) return null;
    const a = ctx.authz.resolve(user, s, kit.cls(s));
    return a.allowed ? a.relation : null;
  };
  kit.isStaffRel = rel => ['lead', 'co', 'admin'].includes(rel);

  // ---- automation registry: every autonomous service runs through kit.every so it is observable and can be run on demand ----
  kit.automations = new Map();
  kit.every = (id, ms, fn, meta = {}) => {
    const a = {
      id,
      title: meta.title || id,
      everyMs: ms,
      lastRunAt: null,
      lastMs: null,
      lastResult: null,
      lastError: null,
      runs: 0,
      errors: 0,
      running: false,
      fn,
      enabled: true,
    };
    kit.automations.set(id, a);
    a.run = async (manual = false) => {
      if (a.running) return { skipped: 'already_running' };
      if (!a.enabled && !manual) return { skipped: 'disabled' };
      if (!manual && ctx.b11?.isLeader && !id.startsWith('b11-lease') && !ctx.b11.isLeader())
        return { skipped: 'not_leader' };
      a.running = true;
      const t0 = Date.now();
      try {
        const res = await fn();
        a.lastResult = res === undefined ? { ok: true } : res;
        a.lastError = null;
        return a.lastResult;
      } catch (e) {
        a.errors++;
        a.lastError = String(e.message || e);
        ctx.log.error('automation_failed', { id, msg: a.lastError });
        throw e;
      } finally {
        a.running = false;
        a.runs++;
        a.lastRunAt = Date.now();
        a.lastMs = Date.now() - t0;
      }
    };
    if (ms > 0 && process.env.LC_ROLE !== 'api') {
      const t = setInterval(() => {
        a.run().catch(() => {});
      }, ms);
      t.unref();
      ctx.timers.push(t);
    }
    return a;
  };

  // ---- alerts: one place where automations raise something a human should see ----
  kit.alert = o => {
    const A = T('b3_alerts');
    const key = o.key || `${o.kind}:${o.sessionId || ''}`;
    const ttl = o.ttlMs ?? 15 * MIN;
    const dup = A.find(x => x.key === key && Date.now() - x.createdAt < ttl);
    if (dup) return { ...dup, duplicate: true };
    const rec = A.insert({
      kind: o.kind,
      severity: o.severity || 'info',
      sessionId: o.sessionId || null,
      key,
      text: o.text,
      data: o.data || null,
      audience: o.audience || (o.sessionId ? 'staff' : 'admins'),
      ackBy: null,
      ackAt: null,
    });
    let to = Array.isArray(o.audience)
      ? o.audience
      : o.audience === 'admins' || !o.sessionId
        ? kit.adminIds()
        : [...kit.staffIdsOf(T('sessions').get(o.sessionId)), ...(o.alsoAdmins ? kit.adminIds() : [])];
    if (o.notify !== false && to.length)
      ctx.notify(to, {
        type: 'smart.alert',
        title: (o.severity === 'critical' ? 'Critical: ' : '') + o.kind.replace(/[._-]/g, ' '),
        body: o.text,
        sessionId: o.sessionId || undefined,
        dedupeKey: 'b3a:' + rec.id,
      });
    if (o.sessionId)
      ctx.rt.publish(
        o.sessionId,
        'smart.alert',
        { id: rec.id, kind: o.kind, severity: rec.severity, text: o.text },
        { staffOnly: true },
      );
    ctx.bus.emit('smart.alert', rec);
    return rec;
  };
  kit.audit = (type, payload, o = {}) =>
    ctx.audit.append({
      type,
      sessionId: o.sessionId ?? null,
      actorId: o.actorId || 'system',
      actorRole: o.actorRole || 'system',
      targetId: o.targetId ?? null,
      correlationId: o.correlationId,
      payload: payload || {},
    });
  kit.cfg = (id, def) => {
    const k = 'b3cfg:' + id;
    return {
      get: () => ({ ...def, ...(T('kv').get(k)?.v || {}) }),
      set(v) {
        const cur = { ...def, ...(T('kv').get(k)?.v || {}), ...v };
        T('kv').get(k) ? T('kv').update(k, { v: cur }) : T('kv').insert({ id: k, v: cur });
        return cur;
      },
    };
  };
  // auto(): registers GET status + PUT config routes and the interval for an autonomous service. extra(r) adds fields to the status response.
  kit.auto = (id, def, o) => {
    const cfg = kit.cfg(id, def);
    const schema = {};
    for (const [k, v] of Object.entries(def))
      schema[k] =
        typeof v === 'boolean'
          ? 'bool?'
          : typeof v === 'number'
            ? `num:${o.ranges?.[k] || '0..100000000'}?`
            : 'str:0..200?';
    const a = o.every
      ? kit.every(id, o.every[0], () => o.every[1](cfg.get()), { title: o.title || id })
      : null;
    const info = () =>
      a && {
        enabled: a.enabled,
        everyS: a.everyMs / 1000,
        lastRunAt: a.lastRunAt,
        lastMs: a.lastMs,
        runs: a.runs,
        errors: a.errors,
        lastError: a.lastError,
        lastResult: a.lastResult,
      };
    ctx.route('GET', `/api/v1/b3/auto/${id}/status`, { need: 'any', roles: ['trainer', 'admin'] }, r => ({
      config: cfg.get(),
      automation: info(),
      ...(o.extra ? o.extra(r, cfg.get()) : {}),
    }));
    ctx.route('PUT', `/api/v1/b3/auto/${id}/config`, { need: 'admin' }, r => {
      const b = ctx.validate(r.body, schema);
      const before = cfg.get();
      const v = cfg.set(b);
      ctx.log.audit(r, 'b3.config.changed', { id, before, after: v });
      return { config: v };
    });
    return { cfg: cfg.get, a };
  };
  kit.ATTENDED = ['present', 'late', 'left_early'];
  kit.COUNTED = ['present', 'late', 'left_early', 'absent'];
  // attendance matrix over ended sessions (chronological): status(sid, uid) -> 'present'|'late'|'left_early'|'absent'|'excused'|'pending_review'|null
  kit.matrix = (o = {}) => {
    const sessions = kit.endedSessions(o);
    const cells = new Map(),
      students = new Set(),
      rows = new Map();
    for (const s of sessions)
      for (const a of kit.attendanceOf(s.id)) {
        students.add(a.userId);
        cells.set(s.id + '|' + a.userId, kit.statusOf(a));
        rows.set(s.id + '|' + a.userId, a);
      }
    const status = (sid, uid) => cells.get(sid + '|' + uid) || null;
    const rate = (uid, list = sessions) => {
      let a = 0,
        n = 0;
      for (const s of list) {
        const st = status(s.id, uid);
        if (kit.ATTENDED.includes(st)) {
          a++;
          n++;
        } else if (st === 'absent') n++;
      }
      return { attended: a, counted: n, pct: n ? Math.round((1000 * a) / n) / 10 : null };
    };
    return { sessions, students: [...students], status, row: (sid, uid) => rows.get(sid + '|' + uid), rate };
  };
  kit.lateMin = (s, a) => {
    const f = a?.computed?.firstAdmittedAt;
    return f ? Math.max(0, Math.round((f - s.plannedStart) / 60000)) : null;
  };
  // trainers see cohorts they teach; admins see all
  kit.canSeeCohort = (user, cohortId) =>
    user.role === 'admin' ||
    ctx.db
      .t('classes')
      .count(
        c =>
          c.cohortId === cohortId &&
          (c.leadId === user.id || c.coIds.includes(user.id) || c.assessorIds.includes(user.id)),
      ) > 0 ||
    ctx.db.t('sessions').count(s => s.substituteLeadId === user.id && kit.cls(s)?.cohortId === cohortId) > 0;
  kit.needCohort = (r, cohortId) => kit.need(kit.canSeeCohort(r.user, cohortId), 403, 'not_your_cohort');
  kit.studentScope = (r, cohortId) => {
    if (r.user.role === 'student') {
      kit.need(ctx.portal.isEnrolled(r.user.externalId, cohortId), 403, 'not_enrolled');
      return [r.user.id];
    }
    kit.needCohort(r, cohortId);
    return null;
  };
  kit.mineOrAdmin = (r, s) => r.user.role === 'admin' || kit.staffIdsOf(s).includes(r.user.id);
  kit.need = (cond, status, code, extra) => {
    if (!cond) throw new ctx.HttpError(status, code, extra);
  };
  return kit;
}
