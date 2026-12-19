// B4-091: multi-window error-budget burn rate of the API against an availability target, alerting when both windows burn fast.
import { autoUi } from '../../../core/kit.js';
const DEF = { targetPct: 99.5, fastBurn: 14.4, minRequests: 50 };
export default {
  id: 'slo-burn-rate',
  order: 340,
  group: 'platform2',
  codes: {
    'B4-091': [
      'P',
      'SLO burn rate: 5-minute and 1-hour error-budget burn with alert when both exceed the fast-burn factor',
      'samples live in memory (cleared on restart) and only server errors (5xx) count as failures',
    ],
  },
  ui: autoUi('slo-burn-rate', {
    title: 'SLO burn rate',
    summary:
      'Every minute the engine records request and 5xx counters. Burn rate = (5xx ÷ requests) ÷ (1 − target). When both the 5-minute and 1-hour windows exceed the fast-burn factor (and each has enough requests), a critical alert is raised. Standard multi-window method from SRE practice.',
    def: DEF,
    labels: {
      targetPct: 'Availability target (%)',
      fastBurn: 'Fast-burn factor',
      minRequests: 'Min requests per window',
    },
    rows: 'windows',
    cols: [
      { key: 'window', label: 'Window' },
      { key: 'requests', label: 'Requests' },
      { key: 'errors', label: '5xx' },
      { key: 'burn', label: 'Burn rate' },
    ],
    who: ['admin'],
  }),
  init(ctx) {
    const ring = [];
    const win = (ms, c) => {
      const now = Date.now();
      const cut = ring.filter(x => now - x.t <= ms);
      if (cut.length < 2) return { requests: 0, errors: 0, burn: null };
      const a = cut[0],
        b = cut[cut.length - 1];
      const req = b.req - a.req,
        err = b.err - a.err;
      const budget = 1 - c.targetPct / 100;
      return {
        requests: req,
        errors: err,
        burn: req >= c.minRequests && budget > 0 ? Math.round((err / req / budget) * 100) / 100 : null,
      };
    };
    ctx.kit.auto('slo-burn-rate', DEF, {
      ranges: { targetPct: '90..99.99', fastBurn: '1..1000', minRequests: '1..100000' },
      title: 'SLO burn rate',
      every: [
        60000,
        c => {
          ring.push({ t: Date.now(), req: ctx.metrics.requests, err: ctx.metrics.errors });
          while (ring.length > 80) ring.shift();
          const f = win(300000, c),
            s = win(3600000, c);
          const fire = f.burn !== null && s.burn !== null && f.burn >= c.fastBurn && s.burn >= c.fastBurn;
          if (fire)
            ctx.kit.alert({
              kind: 'slo_burn',
              key: 'slo_burn',
              ttlMs: 30 * 60000,
              severity: 'critical',
              audience: 'admins',
              text: `Error budget burning at ${f.burn}x (5 min) and ${s.burn}x (1 h).`,
            });
          return { fire, fast: f.burn, slow: s.burn };
        },
      ],
      extra: (r, c) => ({
        windows:
          r.user.role === 'admin'
            ? [
                ['5 min', 300000],
                ['1 hour', 3600000],
              ].map(([window, ms]) => ({ window, ...win(ms, c) }))
            : [],
      }),
    });
  },
};
