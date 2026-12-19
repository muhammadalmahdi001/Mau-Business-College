// B6-067: measures availability (requests that did not fail with a 5xx) over the traced requests against an objective and shows how fast the error budget is being used.
import { autoSvc } from '../../../lib/b6.js';
const calc = (ctx, c) => {
  const r = (ctx.b6ring || []).slice(-2000);
  const n = r.length,
    bad = r.filter(x => x.status >= 500).length;
  const avail = n ? 100 * (1 - bad / n) : 100;
  const budget = 100 - c.targetPct;
  const burn = n ? Math.round(((100 - avail) / budget) * 100) / 100 : 0;
  return { n, bad, avail: Math.round(avail * 100) / 100, burn };
};
export default autoSvc({
  id: 'slo-error-budget',
  code: 'B6-067',
  group: 'observe6',
  order: 718,
  name: 'Availability objective and error-budget burn rate',
  closes: { 'LC-549': ['B', 'Availability measured against an objective with burn-rate alerting'] },
  summary:
    'Burn 1.0 means failing exactly at the objective; above 2 raises a warning. Uses the last 2,000 traced requests (B6-064).',
  def: { targetPct: 99.5, alertBurn: 2 },
  labels: { targetPct: 'Availability objective (%)', alertBurn: 'Alert at burn rate' },
  ranges: { targetPct: '90..99.99', alertBurn: '1..100' },
  everyMs: 60000,
  rows: 'rows',
  cols: [
    { key: 'label', label: 'Measure' },
    { key: 'value', label: 'Value' },
  ],
  run(ctx, c) {
    const m = calc(ctx, c);
    if (m.n >= 50 && m.burn >= c.alertBurn)
      ctx.kit.alert({
        kind: 'slo.burn',
        severity: 'warning',
        text: `Error budget burning at ${m.burn}× (availability ${m.avail}% against ${c.targetPct}%).`,
        audience: 'admins',
        key: 'b6:slo',
        ttlMs: 1800000,
      });
    return m;
  },
  extra: (ctx, c) => {
    const m = calc(ctx, c);
    return {
      rows: [
        { label: 'Requests measured', value: m.n },
        { label: 'Server errors', value: m.bad },
        { label: 'Availability %', value: m.avail },
        { label: 'Burn rate', value: m.burn },
      ],
    };
  },
});
