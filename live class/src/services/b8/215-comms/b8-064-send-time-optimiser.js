// B8-064: the best hours of day to send a cohort’s reminders, from when its students actually act in the system.
import { rpt, lp } from '../../../lib/b8.js';
export default rpt({
  id: 'send-time-optimiser',
  code: 'B8-064',
  group: 'comms8',
  order: 1408,
  path: '/api/v1/b8/comms/send-time',
  name: 'Send-time optimiser: when a cohort is most active',
  summary:
    'Counts the cohort’s student actions per Nairobi hour over 60 days (chat messages, poll answers, quiz starts, material opens), smooths each hour with its neighbours (¼, ½, ¼, wrapping around midnight) and recommends the three best hours between 06:00 and 21:00.',
  fields: [{ name: 'cohortId', label: 'Cohort', ref: 'cohorts' }],
  cols: [
    { key: 'hour', label: 'Hour' },
    { key: 'score', label: 'Smoothed activity' },
    { key: 'rank', label: 'Rank' },
  ],
  run(ctx, r) {
    const cid = String(r.query.cohortId || '');
    if (!ctx.portal.cohort(cid)) throw new ctx.HttpError(400, 'unknown_cohort');
    ctx.kit.needCohort(r, cid);
    const users = new Set(ctx.kit.cohortUserIds(cid));
    const since = Date.now() - 60 * 86400000;
    const h = Array(24).fill(0);
    const add = (u, ts) => {
      if (users.has(u) && ts >= since) h[lp(ts).hh]++;
    };
    for (const c of ctx.db.t('chat').all()) if (c.role === 'student') add(c.userId, c.ts);
    for (const p of ctx.db.t('poll_responses').all()) add(p.userId, p.createdAt);
    for (const a of ctx.db.t('quiz_attempts').all()) add(a.userId, a.startedAt);
    for (const m of ctx.db.t('material_access').all()) add(m.userId, m.ts || m.createdAt);
    const sm = h.map((_, i) => 0.25 * h[(i + 23) % 24] + 0.5 * h[i] + 0.25 * h[(i + 1) % 24]);
    const total = h.reduce((a, b) => a + b, 0);
    const order = sm
      .map((v, i) => ({ hour: i, score: Math.round(v * 100) / 100 }))
      .filter(x => x.hour >= 6 && x.hour <= 21)
      .sort((a, b) => b.score - a.score || a.hour - b.hour);
    const rows = order.slice(0, 3).map((x, i) => ({ ...x, rank: i + 1 }));
    return {
      rows,
      actions: total,
      histogram: h,
      summary:
        total < 20 ? 'Fewer than 20 actions: recommendation is weak.' : `Best hour ${rows[0].hour}:00.`,
    };
  },
});
