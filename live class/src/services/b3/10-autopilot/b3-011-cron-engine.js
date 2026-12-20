// B3-011: 5-field cron parser with next/previous fire-time search in a real time zone (default Africa/Nairobi). Published as ctx.b3.cron for the other automations.
const RANGES = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7],
];
const field = (f, [lo, hi]) => {
  const set = new Set();
  for (const part of String(f).split(',')) {
    const [rng, stepS] = part.split('/');
    const step = stepS === undefined ? 1 : Number(stepS);
    if (!Number.isInteger(step) || step < 1) throw new Error('bad step in "' + part + '"');
    let a, b;
    if (rng === '*') {
      a = lo;
      b = hi;
    } else if (rng.includes('-')) [a, b] = rng.split('-').map(Number);
    else {
      a = Number(rng);
      b = stepS !== undefined ? hi : a;
    }
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < lo || b > hi || a > b)
      throw new Error('value out of range in "' + part + '" (allowed ' + lo + '-' + hi + ')');
    for (let v = a; v <= b; v += step) set.add(v);
  }
  return set;
};
export default {
  id: 'cron-engine',
  order: 110,
  group: 'autopilot',
  codes: {
    'B3-011': [
      'B',
      'Cron engine: 5-field expressions (lists, ranges, steps), next/previous fire times in Africa/Nairobi, shared as ctx.b3.cron',
    ],
  },
  ui: {
    scope: 'global',
    who: ['any'],
    title: 'Cron schedule preview',
    summary:
      'Standard 5-field cron (minute hour day-of-month month day-of-week). Shows the next fire times in Nairobi time; used by weekly digest, nightly audits and report schedules.',
    actions: [
      {
        id: 'preview',
        label: 'Preview next runs',
        method: 'GET',
        path: '/api/v1/b3/cron/preview',
        fields: [
          { name: 'expr', label: 'Expression', type: 'text', default: '0 7 * * 1' },
          { name: 'n', label: 'How many', type: 'number', default: 5, optional: true },
        ],
        render: {
          type: 'table',
          rows: 'runs',
          cols: [
            { key: 'ts', label: 'UTC instant', fmt: 'time' },
            { key: 'local', label: 'Nairobi local' },
            { key: 'weekday', label: 'Day' },
          ],
        },
      },
    ],
  },
  init(ctx) {
    const { tz } = ctx.kit;
    const Z = 'Africa/Nairobi';
    const offsetAt = (ts, zone) => {
      const p = tz.parts(ts, zone);
      return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm) - Math.floor(ts / 60000) * 60000;
    };
    const localToUtc = (y, m, d, hh, mm, zone = Z) => {
      const g = Date.UTC(y, m - 1, d, hh, mm);
      let ts = g - offsetAt(g, zone);
      ts = g - offsetAt(ts, zone);
      return ts;
    };
    const parse = expr => {
      const f = String(expr || '')
        .trim()
        .split(/\s+/);
      if (f.length !== 5) throw new Error('expected 5 fields: minute hour day-of-month month day-of-week');
      const [min, hour, dom, mon, dow] = f.map((x, i) => field(x, RANGES[i]));
      if (dow.has(7)) {
        dow.delete(7);
        dow.add(0);
      }
      return {
        min,
        hour,
        dom,
        mon,
        dow,
        domStar: f[2] === '*' || f[2].startsWith('*/'),
        dowStar: f[4] === '*' || f[4].startsWith('*/'),
      };
    };
    const dayOk = (c, y, m, d, wd) =>
      c.mon.has(m) &&
      (c.domStar && c.dowStar
        ? true
        : c.domStar
          ? c.dow.has(wd)
          : c.dowStar
            ? c.dom.has(d)
            : c.dom.has(d) || c.dow.has(wd));
    const dayFires = (c, y, m, d, zone) => {
      const out = [];
      for (const hh of [...c.hour].sort((a, b) => a - b))
        for (const mm of [...c.min].sort((a, b) => a - b)) out.push(localToUtc(y, m, d, hh, mm, zone));
      return out;
    };
    const dayAt = (base, i) => {
      const dt = new Date(Date.UTC(base.y, base.m - 1, base.d + i));
      return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate(), wd: dt.getUTCDay() };
    };
    const next = (expr, from = Date.now(), n = 1, zone = Z) => {
      const c = parse(expr),
        base = tz.parts(from, zone),
        out = [];
      for (let i = 0; i < 800 && out.length < n; i++) {
        const D = dayAt(base, i);
        if (!dayOk(c, D.y, D.m, D.d, D.wd)) continue;
        for (const t of dayFires(c, D.y, D.m, D.d, zone)) if (t > from && out.length < n) out.push(t);
      }
      return out;
    };
    const prev = (expr, from = Date.now(), zone = Z) => {
      const c = parse(expr),
        base = tz.parts(from, zone);
      for (let i = 0; i < 800; i++) {
        const D = dayAt(base, -i);
        if (!dayOk(c, D.y, D.m, D.d, D.wd)) continue;
        const ts = dayFires(c, D.y, D.m, D.d, zone).filter(t => t <= from);
        if (ts.length) return ts[ts.length - 1];
      }
      return null;
    };
    ctx.b3.cron = {
      parse,
      next,
      prev,
      localToUtc,
      offsetAt,
      zone: Z,
      matches: (expr, ts = Date.now(), zone = Z) => {
        const p = tz.parts(ts, zone),
          c = parse(expr),
          wd = p.wd;
        return c.min.has(p.mm) && c.hour.has(p.hh) && dayOk(c, p.y, p.m, p.d, wd);
      },
    };
    ctx.route('GET', '/api/v1/b3/cron/preview', { need: 'any' }, r => {
      const b = ctx.validate(r.query, { expr: 'str:5..80', n: 'int:1..20?', from: 'int:0..99999999999999?' });
      try {
        const runs = next(b.expr, b.from ?? Date.now(), b.n || 5).map(ts => ({
          ts,
          local: new Intl.DateTimeFormat('en-GB', {
            timeZone: Z,
            dateStyle: 'medium',
            timeStyle: 'short',
          }).format(ts),
          weekday: tz.WD[tz.parts(ts, Z).wd],
        }));
        return { expr: b.expr, zone: Z, runs };
      } catch (e) {
        throw new ctx.HttpError(400, 'invalid_cron', { detail: e.message });
      }
    });
  },
};
