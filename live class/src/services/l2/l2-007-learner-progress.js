// L2-007: the learner's attendance progress in full: per-class history with lateness, the rate against the
// college's required percentage, what is still reachable, a pattern by weekday and open concerns.
// The same numbers drive the "what if I miss the next class" calculator in the browser.
import { learnerService, cohortsOfUser, standingFor, sessionsOfUser } from '../../lib/l2.js';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function weekdayPattern(perClass, zone = 'Africa/Nairobi') {
  const rows = WEEKDAYS.map(day => ({ day, counted: 0, attended: 0 }));
  const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'short' });
  for (const c of perClass) {
    const idx = WEEKDAYS.indexOf(fmt.format(new Date(c.date)));
    if (idx < 0) continue;
    rows[idx].counted += 1;
    if (['present', 'late', 'left_early'].includes(c.status)) rows[idx].attended += 1;
  }
  return rows.map(r => ({ ...r, pct: r.counted ? Math.round((1000 * r.attended) / r.counted) / 10 : null }));
}

export default learnerService({
  id: 'l2-learner-progress',
  code: 'L2-007',
  order: 7007,
  text: 'Learner progress: per-class attendance history with lateness, standing against the required percentage, weekday pattern, open concerns',
  routes(ctx) {
    ctx.route('GET', '/api/v1/learner/progress', { need: 'any', roles: ['student'] }, r => {
      const views = new Map(sessionsOfUser(ctx, r.user).map(s => [s.id, s]));
      const disputes = ctx.db.t('disputes').where(d => d.userId === r.user.id && views.has(d.sessionId));
      const cohorts = cohortsOfUser(ctx, r.user).map(c => {
        const standing = standingFor(ctx, r.user, c.cohortId);
        return {
          ...c,
          ...standing,
          weekdays: weekdayPattern(standing.perClass),
          perClass: standing.perClass.map(p => ({
            ...p,
            concern: disputes.find(d => d.sessionId === p.sessionId)?.status || null,
          })),
        };
      });
      return { generatedAt: Date.now(), cohorts };
    });
  },
});
