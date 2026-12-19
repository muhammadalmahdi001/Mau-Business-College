// Achievements are pure predicates over the derived statistics, so they can be audited and tested.
// An achievement is "unlocked" whenever its predicate is true; unlock times are recorded the first
// time the learner's overview sees it, and a notification is raised once.

const def = (id, title, description, tier, bonusXp, test, hint) => ({ id, title, description, tier, bonusXp, test, hint });

export const ACHIEVEMENTS = [
  def('first-run', 'First steps', 'Run your first lab feature.', 'bronze', 5, (s) => s.totalRuns >= 1),
  def('ten-features', 'Curious', 'Try 10 different features.', 'bronze', 10, (s) => s.featuresTried >= 10),
  def('twenty-five-features', 'Explorer', 'Try 25 different features.', 'silver', 20, (s) => s.featuresTried >= 25),
  def('fifty-features', 'Cartographer', 'Try 50 different features.', 'gold', 40, (s) => s.featuresTried >= 50),
  def('hundred-features', 'Whole map', 'Try 100 different features.', 'platinum', 100, (s) => s.featuresTried >= 100),
  def('three-labs', 'Well rounded', 'Work in 3 different labs.', 'bronze', 10, (s) => s.labsTouched >= 3),
  def('six-labs', 'Polymath', 'Work in 6 different labs.', 'silver', 25, (s) => s.labsTouched >= 6),
  def('lab-half', 'Halfway there', 'Try at least half of the features in one lab.', 'silver', 25, (s) => s.labs.some((l) => l.total >= 6 && l.pct >= 50)),
  def('lab-complete', 'Lab complete', 'Try every feature in one lab.', 'platinum', 75, (s) => s.labs.some((l) => l.total >= 6 && l.tried === l.total)),
  def('streak-3', 'Three in a row', 'Be active on 3 days in a row.', 'bronze', 10, (s) => s.streak.longest >= 3),
  def('streak-7', 'A full week', 'Be active on 7 days in a row.', 'silver', 30, (s) => s.streak.longest >= 7),
  def('streak-30', 'Habit formed', 'Be active on 30 days in a row.', 'platinum', 150, (s) => s.streak.longest >= 30),
  def('runs-50', 'Practice', 'Complete 50 runs in total.', 'bronze', 10, (s) => s.totalRuns >= 50),
  def('runs-250', 'Dedicated', 'Complete 250 runs in total.', 'silver', 30, (s) => s.totalRuns >= 250),
  def('runs-1000', 'Relentless', 'Complete 1,000 runs in total.', 'gold', 80, (s) => s.totalRuns >= 1000),
  def('retry', 'Second look', 'Run the same feature on 3 different days.', 'bronze', 10, (s) => [...s.perFeature.values()].some((n) => n >= 3) && s.activeDays >= 3),
  def('first-track', 'On track', 'Finish a learning track.', 'silver', 30, (s) => s.tracksComplete >= 1),
  def('three-tracks', 'Pathfinder', 'Finish 3 learning tracks.', 'gold', 80, (s) => s.tracksComplete >= 3),
  def('first-task', 'Assignment done', 'Have a trainer accept a task.', 'silver', 30, (s) => s.tasksAccepted >= 1),
  def('five-tasks', 'Reliable', 'Have a trainer accept 5 tasks.', 'gold', 80, (s) => s.tasksAccepted >= 5),
  def('first-note', 'Lab notebook', 'Write a note in your journal.', 'bronze', 5, (s) => s.notes >= 1),
  def('ten-notes', 'Reflective', 'Write 10 journal notes.', 'silver', 20, (s) => s.notes >= 10),
  def('first-review', 'Spaced out', 'Complete a spaced-review.', 'bronze', 5, (s) => s.reviewsDone >= 1),
  def('twenty-reviews', 'Memory keeper', 'Complete 20 spaced-reviews.', 'silver', 25, (s) => s.reviewsDone >= 20),
  def('first-quiz', 'Quiz taker', 'Pass a track quiz.', 'bronze', 10, (s) => s.quizzesPassed >= 1),
  def('five-quizzes', 'Well read', 'Pass 5 different track quizzes.', 'silver', 30, (s) => s.quizzesPassed >= 5),
  def('perfect-quiz', 'Full marks', 'Score 100% on a track quiz.', 'gold', 40, (s) => s.quizzesPerfect >= 1),
  def('challenge-1', 'Challenger', 'Complete a daily challenge.', 'bronze', 5, (s) => s.challengeDays >= 1),
  def('challenge-10', 'Ten challenges', 'Complete 10 daily challenges.', 'silver', 25, (s) => s.challengeDays >= 10),
  def('challenge-streak-5', 'Five-day challenge streak', 'Complete the daily challenge 5 days in a row.', 'gold', 50, (s) => s.challengeStreak >= 5),
  def('level-5', 'Level 5', 'Reach level 5.', 'silver', 0, (s) => s.level >= 5),
  def('level-10', 'Level 10', 'Reach level 10.', 'gold', 0, (s) => s.level >= 10),
  def('night-owl', 'Night owl', 'Run at least 5 features between 22:00 and 04:00.', 'bronze', 5, (s) => s.hours.slice(22).concat(s.hours.slice(0, 4)).reduce((x, y) => x + y, 0) >= 5),
  def('early-bird', 'Early bird', 'Run at least 5 features between 05:00 and 08:00.', 'bronze', 5, (s) => s.hours.slice(5, 8).reduce((x, y) => x + y, 0) >= 5),
  def('learn-from-failure', 'Learn from failure', 'Have 5 runs fail validation and keep going.', 'bronze', 5, (s) => s.failedRuns >= 5 && s.totalRuns >= 15),
];

export function evaluate(stats) {
  return ACHIEVEMENTS.map((a) => ({
    id: a.id,
    title: a.title,
    description: a.description,
    tier: a.tier,
    bonusXp: a.bonusXp,
    unlocked: !!a.test(stats),
  }));
}

export const bonusXp = (unlockedIds) => ACHIEVEMENTS.filter((a) => unlockedIds.includes(a.id)).reduce((n, a) => n + a.bonusXp, 0);
