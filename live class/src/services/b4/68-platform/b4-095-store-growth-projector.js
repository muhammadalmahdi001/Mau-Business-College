// B4-095: samples table row counts and projects how many rows each will hold in 30 days at the observed growth rate.
import { autoUi } from '../../../core/kit.js';
const DEF = { rowLimit: 200000 };
export default {
  id: 'store-growth-projector',
  order: 344,
  group: 'platform2',
  codes: {
    'B4-095': [
      'P',
      'Store growth projector: rows per table now, growth per hour and rows in 30 days',
      'history starts at process start (not persisted), so projections need a few hours of uptime to mean anything',
    ],
  },
  ui: autoUi('store-growth-projector', {
    title: 'Store growth projector',
    summary:
      'Every 10 minutes the row count of every table is sampled. Growth per hour is the slope between the first and latest samples; the 30-day projection is current rows + 720 × growth. Tables projected beyond the row limit raise one alert per day.',
    def: DEF,
    labels: { rowLimit: 'Row limit per table for alerts' },
    rows: 'tables',
    cols: [
      { key: 'table', label: 'Table' },
      { key: 'rows', label: 'Rows' },
      { key: 'perHour', label: 'Growth / h' },
      { key: 'in30d', label: 'Rows in 30 d' },
    ],
    who: ['admin'],
  }),
  init(ctx) {
    const hist = [];
    const sample = () => {
      const o = { t: Date.now(), n: {} };
      for (const [k, t] of Object.entries(ctx.db.tables)) o.n[k] = t.count();
      return o;
    };
    const proj = c => {
      if (hist.length < 2) return [];
      const a = hist[0],
        b = hist[hist.length - 1];
      const h = (b.t - a.t) / 3600000;
      if (h <= 0) return [];
      return Object.entries(b.n)
        .map(([table, rows]) => {
          const g = (rows - (a.n[table] || 0)) / h;
          return { table, rows, perHour: Math.round(g * 10) / 10, in30d: Math.round(rows + 720 * g) };
        })
        .sort((x, y) => y.in30d - x.in30d);
    };
    ctx.kit.auto('store-growth-projector', DEF, {
      ranges: { rowLimit: '1000..100000000' },
      title: 'Store growth projector',
      every: [
        600000,
        c => {
          hist.push(sample());
          while (hist.length > 144) hist.shift();
          let alerts = 0;
          for (const x of proj(c))
            if (
              x.in30d > c.rowLimit &&
              !ctx.kit.alert({
                kind: 'store_growth',
                key: 'growth:' + x.table,
                ttlMs: 86400000,
                severity: 'warn',
                audience: 'admins',
                text: `Table ${x.table} is projected to reach ${x.in30d} rows in 30 days (limit ${c.rowLimit}).`,
              }).duplicate
            )
              alerts++;
          return { alerts, samples: hist.length };
        },
      ],
      extra: (r, c) => ({ tables: r.user.role === 'admin' ? proj(c).slice(0, 25) : [] }),
    });
  },
};
