// B8-108: feature flags that have sat unchanged for a long time at 0% or 100%: candidates to remove from the code.
import { watched, b8t } from '../../../lib/b8.js';
export default watched({
  id: 'flag-staleness-audit',
  code: 'B8-108',
  group: 'ops8',
  order: 1710,
  everyMs: 86400000,
  path: '/api/v1/b8/ops/flag-staleness',
  who: ['admin'],
  need: { need: 'admin' },
  name: 'Flag staleness audit: rollout flags nobody has changed for weeks',
  summary:
    'The platform does not record when a rollout flag last changed, so each daily run remembers the percentage it saw and the day it first saw that value. A flag unchanged for N days (default 30) is reported: at 100% the flag can be removed and the feature made permanent; at 0% the feature is dead code; anything between is a rollout that stalled. History only starts from the first run.',
  fields: [{ name: 'days', label: 'Unchanged for (days)', type: 'number', default: 30, optional: true }],
  cols: [
    { key: 'flag', label: 'Flag' },
    { key: 'percent', label: 'Rollout %' },
    { key: 'days', label: 'Unchanged (days)' },
    { key: 'advice', label: 'Suggestion' },
  ],
  run(ctx, r) {
    const S = b8t(ctx)('flag_seen'),
      flags = ctx.db.t('kv').get('b3rollout')?.v || {},
      now = Date.now();
    if (r.system || !S.count())
      for (const [f, p] of Object.entries(flags)) {
        const x = S.find(s => s.flag === f);
        if (!x) S.insert({ flag: f, percent: p, since: now });
        else if (x.percent !== p) S.update(x.id, { percent: p, since: now });
      }
    const min = Math.max(0, Number(r.query.days ?? 30)) * 86400000;
    const rows = S.where(x => x.flag in flags && now - x.since >= min)
      .map(x => ({
        flag: x.flag,
        percent: x.percent,
        days: Math.floor((now - x.since) / 86400000),
        advice:
          x.percent >= 100
            ? 'Remove the flag; the feature is permanent'
            : x.percent <= 0
              ? 'Remove the feature code; it never reaches anyone'
              : 'Rollout stalled: finish or revert',
      }))
      .sort((a, b) => b.days - a.days);
    return { rows, summary: `${rows.length} stale flag(s) of ${Object.keys(flags).length}.` };
  },
});
