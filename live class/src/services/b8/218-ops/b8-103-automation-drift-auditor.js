// B8-103: automations that are overdue, never ran, or fail most of the time.
import { watched } from '../../../lib/b8.js';
export const drift = (a, now, uptimeMs) => {
  if (!a.enabled) return null;
  if (a.lastRunAt && now - a.lastRunAt > 3 * a.everyMs + 60000)
    return `overdue by ${Math.round((now - a.lastRunAt - a.everyMs) / 60000)} min`;
  if (!a.lastRunAt && uptimeMs > 2 * a.everyMs + 60000) return 'has never run';
  if (a.runs >= 4 && a.errors / (a.runs + a.errors) > 0.5)
    return `failing: ${a.errors} errors in ${a.runs + a.errors} runs`;
  return null;
};
export default watched({
  id: 'automation-drift-auditor',
  code: 'B8-103',
  group: 'ops8',
  order: 1705,
  alert: 'ops.automation_drift',
  path: '/api/v1/b8/ops/automation-drift',
  who: ['admin'],
  need: { need: 'admin' },
  name: 'Automation drift auditor: automations that stopped doing their job',
  summary:
    'Each enabled automation is compared with its own schedule: last run more than three intervals ago (plus a minute) is overdue; no run at all after two intervals of uptime is “never ran”; more than half of attempts failing (with at least 4 runs) is failing. Paused automations are skipped. Complements the automation monitor, which shows status but does not judge it.',
  cols: [
    { key: 'id', label: 'Automation' },
    { key: 'everyMin', label: 'Every (min)' },
    { key: 'problem', label: 'Problem' },
    { key: 'lastError', label: 'Last error' },
  ],
  run(ctx) {
    const now = Date.now(),
      up = process.uptime() * 1000;
    const rows = [];
    for (const a of ctx.kit.automations.values()) {
      const p = drift(a, now, up);
      if (p)
        rows.push({
          id: a.id,
          everyMin: Math.round(a.everyMs / 6000) / 10,
          problem: p,
          lastError: a.lastError || '',
        });
    }
    return {
      rows,
      total: ctx.kit.automations.size,
      summary: `${rows.length} of ${ctx.kit.automations.size} automation(s) drifting.`,
    };
  },
});
