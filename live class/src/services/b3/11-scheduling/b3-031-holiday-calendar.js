// B3-031: Kenyan public-holiday calendar (fixed dates + Easter-derived + Sunday→Monday rule + admin extras) that can warn on or block scheduling a class on a holiday.
import { autoUi } from '../../../core/kit.js';
const DEF = { block: false };
const FIXED = [
  [1, 1, "New Year's Day"],
  [5, 1, 'Labour Day'],
  [6, 1, 'Madaraka Day'],
  [10, 20, 'Mashujaa Day'],
  [12, 12, 'Jamhuri Day'],
  [12, 25, 'Christmas Day'],
  [12, 26, 'Boxing Day'],
];
const easter = y => {
  const a = y % 19,
    b = Math.floor(y / 100),
    c = y % 100,
    d = Math.floor(b / 4),
    e = b % 4,
    f = Math.floor((b + 8) / 25),
    g = Math.floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30,
    i = Math.floor(c / 4),
    k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mo = Math.floor((h + l - 7 * m + 114) / 31),
    da = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(y, mo - 1, da);
};
const key = ms => new Date(ms).toISOString().slice(0, 10);
export default {
  id: 'holiday-calendar',
  order: 120,
  group: 'scheduling',
  codes: {
    'B3-031': [
      'P',
      'Holiday calendar: Kenya fixed holidays, Good Friday/Easter Monday, Sunday→Monday rule, admin extras; optional scheduling block',
      'Moveable Islamic holidays and one-off proclamations must be added by an admin; list not verified against the Gazette',
    ],
  },
  ui: {
    scope: 'global',
    who: ['any'],
    title: 'Holiday calendar',
    summary:
      'Fixed-date holidays plus Good Friday and Easter Monday (computed). If a holiday falls on a Sunday the next Monday is also treated as a holiday. Admin extras cover Eid and proclaimed days. With "block" on, creating a class on a holiday is refused as a conflict.',
    actions: [
      {
        id: 'year',
        label: 'Holidays in a year',
        method: 'GET',
        path: '/api/v1/b3/sched/holidays',
        fields: [{ name: 'year', label: 'Year', type: 'number', default: 2026 }],
        auto: true,
        render: {
          type: 'table',
          rows: 'holidays',
          cols: [
            { key: 'date', label: 'Date' },
            { key: 'weekday', label: 'Day' },
            { key: 'name', label: 'Holiday' },
            { key: 'source', label: 'Source' },
          ],
        },
      },
      {
        id: 'add',
        label: 'Add extra holiday',
        who: ['admin'],
        method: 'POST',
        path: '/api/v1/b3/sched/holidays/extra',
        fields: [
          { name: 'date', label: 'Date (YYYY-MM-DD)', type: 'text' },
          { name: 'name', label: 'Name', type: 'text' },
        ],
        render: { type: 'kv', path: 'holiday' },
      },
      {
        id: 'rm',
        label: 'Remove extra holiday',
        who: ['admin'],
        method: 'POST',
        path: '/api/v1/b3/sched/holidays/extra/remove',
        fields: [{ name: 'date', label: 'Date', type: 'text' }],
        render: { type: 'kv' },
      },
      {
        id: 'blk',
        label: 'Block scheduling on holidays',
        who: ['admin'],
        method: 'PUT',
        path: '/api/v1/b3/auto/holiday-calendar/config',
        fields: [{ name: 'block', label: 'Block', type: 'checkbox' }],
        render: { type: 'kv', path: 'config' },
      },
    ],
  },
  init(ctx) {
    const X = () => ctx.db.t('b3_holidays_extra');
    const cfgH = ctx.kit.cfg('holiday-calendar', DEF);
    const { tz } = ctx.kit;
    const cache = new Map();
    const year = y => {
      if (cache.has(y)) return cache.get(y);
      const m = new Map();
      const put = (ms, name, source) => {
        if (!m.has(key(ms))) m.set(key(ms), { date: key(ms), name, source });
      };
      for (const [mo, d, name] of FIXED) {
        const ms = Date.UTC(y, mo - 1, d);
        put(ms, name, 'fixed');
        if (new Date(ms).getUTCDay() === 0) put(ms + 86400000, name + ' (observed Monday)', 'sunday-rule');
      }
      const e = easter(y);
      put(e - 2 * 86400000, 'Good Friday', 'easter');
      put(e + 86400000, 'Easter Monday', 'easter');
      cache.set(y, m);
      return m;
    };
    const isHoliday = ts => {
      const k = tz.dayKey(ts);
      const y = +k.slice(0, 4);
      return (
        year(y).get(k) ||
        (X().find(x => x.date === k) && {
          date: k,
          name: X().find(x => x.date === k).name,
          source: 'admin',
        }) ||
        null
      );
    };
    ctx.b3.holidays = {
      isHoliday,
      list: y =>
        [
          ...year(y).values(),
          ...X()
            .where(x => x.date.startsWith(y + '-'))
            .map(x => ({ date: x.date, name: x.name, source: 'admin' })),
        ].sort((a, b) => a.date.localeCompare(b.date)),
    };
    ctx.conflictChecks.push(({ start }) => {
      if (!cfgH.get().block) return [];
      const h = isHoliday(start);
      return h ? [{ kind: 'holiday', title: h.name, date: h.date }] : [];
    });
    ctx.route('GET', '/api/v1/b3/sched/holidays', { need: 'any' }, r => {
      const b = ctx.validate(r.query, { year: 'int:2000..2100' });
      return {
        holidays: ctx.b3.holidays
          .list(b.year)
          .map(h => ({ ...h, weekday: tz.WD[new Date(h.date + 'T12:00:00Z').getUTCDay()] })),
        block: cfgH.get().block,
      };
    });
    ctx.route('POST', '/api/v1/b3/sched/holidays/extra', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { date: 'str:10..10', name: 'str:3..80' });
      if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date) || Number.isNaN(Date.parse(b.date)))
        throw new ctx.HttpError(400, 'invalid_date');
      const h = X().find(x => x.date === b.date) || X().insert({ date: b.date, name: b.name });
      ctx.log.audit(r, 'holiday.added', b);
      return { holiday: h };
    });
    ctx.route('POST', '/api/v1/b3/sched/holidays/extra/remove', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { date: 'str:10..10' });
      const h = X().find(x => x.date === b.date);
      if (!h) throw new ctx.HttpError(404, 'not_an_extra_holiday');
      X().remove(h.id);
      ctx.log.audit(r, 'holiday.removed', b);
      return { ok: true };
    });
    ctx.route('PUT', '/api/v1/b3/auto/holiday-calendar/config', { need: 'admin' }, r => {
      const b = ctx.validate(r.body, { block: 'bool?' });
      const v = cfgH.set(b);
      ctx.log.audit(r, 'b3.config.changed', { id: 'holiday-calendar', after: v });
      return { config: v };
    });
  },
};
