// B9-078: the automation timers grouped by interval, with the estimated runs per hour and any that never ran or keep failing.
import { rpt, round } from '../../../lib/b9.js';
export default rpt({
  id: 'automation-load',
  code: 'B9-078',
  group: 'ops9',
  order: 2078,
  who: ['admin'],
  path: '/api/v1/b9/ops/automation-load',
  name: 'Automation load: how many timers fire how often, and which are unhealthy',
  summary:
    'Lists every registered automation with its interval, runs, errors and last duration, then totals the expected runs per hour. Automations with errors above 20% of runs, or older than three intervals without a run, are marked. A crowd of timers on the same short interval will all wake at once.',
  cols: [
    { key: 'id', label: 'Automation' },
    { key: 'everyS', label: 'Every (s)' },
    { key: 'runs', label: 'Runs' },
    { key: 'errors', label: 'Errors' },
    { key: 'lastMs', label: 'Last (ms)' },
    { key: 'flag', label: 'Flag' },
  ],
  run(ctx) {
    const now = Date.now();
    const rows = [];
    let perHour = 0;
    for (const [id, a] of ctx.kit.automations) {
      if (a.everyMs > 0) perHour += 3600000 / a.everyMs;
      let flag = '';
      if (a.runs && a.errors / a.runs > 0.2) flag = 'failing';
      else if (a.everyMs > 0 && a.enabled && a.lastRunAt && now - a.lastRunAt > 3 * a.everyMs)
        flag = 'overdue';
      rows.push({ id, everyS: a.everyMs / 1000, runs: a.runs, errors: a.errors, lastMs: a.lastMs, flag });
    }
    rows.sort((a, b) => (b.flag ? 1 : 0) - (a.flag ? 1 : 0) || a.everyS - b.everyS);
    return {
      rows,
      runsPerHour: round(perHour, 0),
      summary: `${rows.length} automation(s), about ${round(perHour, 0)} run(s) per hour; ${rows.filter(x => x.flag).length} flagged.`,
    };
  },
});
