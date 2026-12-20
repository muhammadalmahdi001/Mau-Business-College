// L2-008: the achievements screen's data: every badge the college awards, whether the learner has it,
// and how far along the rest are. Awarding stays with the badge service; this only reads.
import { learnerService, cohortsOfUser, standingFor } from '../../lib/l2.js';

export function badgeCatalogue(cfg) {
  return [
    { id: 'first_answer', title: 'First answer', how: 'Answer your first poll or quiz question.', target: 1 },
    {
      id: 'perfect_quiz',
      title: 'Perfect quiz',
      how: 'Score full marks on a quiz of three or more questions.',
      target: 1,
    },
    {
      id: 'streak_a',
      title: 'Attendance streak',
      how: `Attend ${cfg.streakA} classes in a row.`,
      target: cfg.streakA,
    },
    {
      id: 'streak_b',
      title: 'Attendance streak (long)',
      how: `Attend ${cfg.streakB} classes in a row.`,
      target: cfg.streakB,
    },
    {
      id: 'top_participant',
      title: 'Top participant',
      how: `Be the most active learner in a class of ${cfg.topMinPresent} or more present learners.`,
      target: 1,
    },
  ];
}

export default learnerService({
  id: 'l2-achievements',
  code: 'L2-008',
  order: 7008,
  text: "Achievements: badge catalogue with earned state and progress, plus the learner's leaderboard visibility choice",
  routes(ctx) {
    ctx.route('GET', '/api/v1/learner/achievements', { need: 'any', roles: ['student'] }, r => {
      const cfg = ctx.kit.cfg('badge-awarder', { streakA: 5, streakB: 10, topMinPresent: 5 }).get();
      const earned = new Map();
      for (const b of ctx.db.t('b3_badges').where(x => x.userId === r.user.id)) {
        const cur = earned.get(b.badge);
        if (!cur || b.createdAt > cur.at)
          earned.set(b.badge, { at: b.createdAt, count: (cur?.count || 0) + 1 });
        else cur.count += 1;
      }
      let streak = 0;
      for (const c of cohortsOfUser(ctx, r.user))
        streak = Math.max(streak, standingFor(ctx, r.user, c.cohortId).streak.longest);
      const perfect = ctx.db
        .t('quiz_attempts')
        .where(a => a.userId === r.user.id && a.submittedAt && a.max && a.score === a.max)
        .filter(a => (ctx.db.t('quizzes').get(a.quizId)?.questions.length || 0) >= 3).length;
      const answered =
        ctx.db.t('poll_responses').count(x => x.userId === r.user.id) +
        ctx.db.t('quiz_attempts').count(a => a.userId === r.user.id && a.submittedAt);
      const progress = {
        first_answer: answered,
        perfect_quiz: perfect,
        streak_a: streak,
        streak_b: streak,
        top_participant: earned.has('top_participant') ? 1 : 0,
      };
      const catalogue = badgeCatalogue(cfg).map(b => ({
        ...b,
        earned: earned.has(b.id),
        earnedAt: earned.get(b.id)?.at || null,
        times: earned.get(b.id)?.count || 0,
        value: Math.min(b.target, progress[b.id] || 0),
      }));
      return {
        catalogue,
        earnedCount: catalogue.filter(b => b.earned).length,
        total: catalogue.length,
        longestStreak: streak,
        leaderboardVisible: !!ctx.db.t('b3_points_optin').find(x => x.userId === r.user.id),
      };
    });
  },
});
