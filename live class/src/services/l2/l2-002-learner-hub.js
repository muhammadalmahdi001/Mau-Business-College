// L2-002: one call for the learner's home screen: next classes, standing in each cohort, what needs doing now
// (a feedback form, a quiz that is open) and recent badges.
import { learnerService, sessionsOfUser, cohortsOfUser, standingFor, attendedSession } from '../../lib/l2.js';

const DAY = 86400000;

export default learnerService({
  id: 'l2-learner-hub',
  code: 'L2-002',
  order: 7002,
  text: 'Learner hub: upcoming classes, standing per cohort, things to do now and recent badges in one response',
  routes(ctx) {
    ctx.route('GET', '/api/v1/learner/hub', { need: 'any', roles: ['student'] }, r => {
      const now = Date.now();
      const all = sessionsOfUser(ctx, r.user);
      const upcoming = all
        .filter(s => s.plannedEnd > now && !['cancelled', 'archived', 'ended'].includes(s.status))
        .slice(0, 6)
        .map(s => ({ ...s, canJoinNow: !!s.join?.ok }));

      const standings = cohortsOfUser(ctx, r.user).map(c => {
        const { perClass, ...rest } = standingFor(ctx, r.user, c.cohortId);
        return { ...c, ...rest };
      });

      const todo = [];
      const feedback = ctx.db.t('feedback');
      for (const s of all.filter(x => x.status === 'ended' && x.plannedEnd > now - 14 * DAY)) {
        if (!attendedSession(ctx, r.user.id, s.id)) continue;
        if (feedback.find(f => f.sessionId === s.id && f.userId === r.user.id)) continue;
        todo.push({ kind: 'feedback', sessionId: s.id, title: s.title, at: s.plannedEnd });
      }
      const attempts = ctx.db.t('quiz_attempts');
      for (const s of all.filter(x => ['live', 'paused'].includes(x.status))) {
        for (const q of ctx.db.t('quizzes').where(x => x.sessionId === s.id && x.status === 'open')) {
          const mine = attempts.find(a => a.quizId === q.id && a.userId === r.user.id);
          if (mine?.submittedAt) continue;
          todo.push({
            kind: 'quiz',
            sessionId: s.id,
            quizId: q.id,
            title: q.title,
            classTitle: s.title,
            timeLimitSec: q.timeLimitSec,
            started: !!mine,
          });
        }
      }

      const badges = ctx.db
        .t('b3_badges')
        .where(b => b.userId === r.user.id)
        .sort((a, b) => b.createdAt - a.createdAt);
      return {
        generatedAt: now,
        upcoming,
        standings,
        todo,
        badges: {
          count: badges.length,
          latest: badges.slice(0, 3).map(b => ({ badge: b.badge, at: b.createdAt })),
        },
      };
    });
  },
});
