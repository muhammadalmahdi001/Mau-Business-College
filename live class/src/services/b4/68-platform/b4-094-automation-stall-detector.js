// B4-094: finds autonomous services that have stopped running on schedule.
import { autoUi } from '../../../core/kit.js';
const DEF = { missedRuns: 3 };
export default {
  id: 'automation-stall-detector',
  order: 343,
  group: 'platform2',
  codes: { 'B4-094': ['B', 'Automation stall detector: enabled automations that missed N scheduled runs'] },
  ui: autoUi('automation-stall-detector', {
    title: 'Automation stall detector',
    summary:
      'Compares each enabled automation’s last run time with its interval. If more than N intervals (plus 10 s) passed since the last run (or since start with none), it is stalled and admins get one alert per automation per hour. Paused automations are ignored.',
    def: DEF,
    labels: { missedRuns: 'Missed runs before alert' },
    rows: 'stalled',
    cols: [
      { key: 'id', label: 'Automation' },
      { key: 'everyS', label: 'Every (s)' },
      { key: 'sinceS', label: 'Since last run (s)' },
    ],
    who: ['admin'],
  }),
  init(ctx) {
    const t0 = Date.now();
    const find = c => {
      const out = [];
      for (const a of ctx.kit.automations.values()) {
        if (!a.enabled || !(a.everyMs > 0) || a.id === 'automation-stall-detector') continue;
        const since = Date.now() - (a.lastRunAt || t0);
        if (since > c.missedRuns * a.everyMs + 10000)
          out.push({ id: a.id, everyS: a.everyMs / 1000, sinceS: Math.round(since / 1000) });
      }
      return out;
    };
    ctx.kit.auto('automation-stall-detector', DEF, {
      ranges: { missedRuns: '2..100' },
      title: 'Automation stall detector',
      every: [
        60000,
        c => {
          let alerts = 0;
          for (const x of find(c))
            if (
              !ctx.kit.alert({
                kind: 'automation_stalled',
                key: 'stall:' + x.id,
                ttlMs: 3600000,
                severity: 'warn',
                audience: 'admins',
                text: `Automation ${x.id} has not run for ${x.sinceS}s (interval ${x.everyS}s).`,
              }).duplicate
            )
              alerts++;
          return { alerts };
        },
      ],
      extra: (r, c) => ({ stalled: r.user.role === 'admin' ? find(c) : [] }),
    });
  },
};
