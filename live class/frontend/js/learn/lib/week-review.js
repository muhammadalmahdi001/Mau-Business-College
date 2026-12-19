// Turns a week's numbers into a few honest, specific lines: what went well and what to look at next. Never scolds,
// never invents a cause, and says nothing when there is nothing useful to say. No DOM.
import { goalProgress, fmtMinutes } from './study-log.js';

export function reviewLines({ classes, quizzes, notes, goals, studyMin, streak, daysLeft }) {
  const good = [];
  const next = [];

  if (classes.scheduled > 0) {
    if (classes.attended === classes.scheduled)
      good.push(
        `You attended all ${classes.scheduled} ${classes.scheduled === 1 ? 'class' : 'classes'} this week.`,
      );
    else if (classes.attended === 0 && daysLeft <= 0)
      next.push(
        `You did not attend any of the ${classes.scheduled} classes this week. Watch the replays and look at your attendance page.`,
      );
    else if (classes.attended < classes.scheduled && daysLeft <= 0)
      next.push(
        `You attended ${classes.attended} of ${classes.scheduled} classes. Watch the replay for the ones you missed.`,
      );
  }
  if (quizzes.taken > 0) {
    if (quizzes.average !== null && quizzes.average >= 70)
      good.push(
        `You averaged ${quizzes.average}% on ${quizzes.taken} ${quizzes.taken === 1 ? 'quiz' : 'quizzes'}.`,
      );
    else if (quizzes.average !== null)
      next.push(
        `Your quiz average was ${quizzes.average}%. Open the review for each quiz and use flashcards on the terms you missed.`,
      );
  }
  if (notes.edited > 0)
    good.push(
      `You wrote or updated ${notes.edited} ${notes.edited === 1 ? 'note' : 'notes'} (${notes.words} words).`,
    );
  else if (classes.attended > 0)
    next.push('You attended class but wrote no notes. Even three lines help you remember.');

  const sg = goalProgress(studyMin, goals.studyMinutes);
  if (goals.studyMinutes) {
    if (sg.met) good.push(`You reached your study goal of ${fmtMinutes(goals.studyMinutes)}.`);
    else if (daysLeft > 0)
      next.push(
        `${fmtMinutes(sg.left)} to go for your study goal, over ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}: about ${fmtMinutes(Math.ceil(sg.left / daysLeft))} a day.`,
      );
    else
      next.push(
        `You studied ${fmtMinutes(studyMin)} of your ${fmtMinutes(goals.studyMinutes)} goal. A smaller goal you can keep is better than a big one you cannot.`,
      );
  }
  if (goals.classes && classes.attended >= goals.classes)
    good.push(`You met your goal of ${goals.classes} classes.`);
  if (goals.notes && notes.edited >= goals.notes) good.push(`You met your goal of ${goals.notes} notes.`);
  if (streak >= 3) good.push(`You have studied ${streak} days in a row.`);
  return { good, next };
}

// Which goal is closest to being met, for the one-line summary on the hub.
export function nextMilestone({ classes, notes, goals, studyMin }) {
  const options = [];
  if (goals.studyMinutes && studyMin < goals.studyMinutes)
    options.push({
      kind: 'study',
      left: goals.studyMinutes - studyMin,
      share: studyMin / goals.studyMinutes,
      text: `${fmtMinutes(goals.studyMinutes - studyMin)} of study to your weekly goal`,
    });
  if (goals.classes && classes.attended < goals.classes)
    options.push({
      kind: 'classes',
      left: goals.classes - classes.attended,
      share: classes.attended / goals.classes,
      text: `${goals.classes - classes.attended} more ${goals.classes - classes.attended === 1 ? 'class' : 'classes'} to your goal`,
    });
  if (goals.notes && notes.edited < goals.notes)
    options.push({
      kind: 'notes',
      left: goals.notes - notes.edited,
      share: notes.edited / goals.notes,
      text: `${goals.notes - notes.edited} more ${goals.notes - notes.edited === 1 ? 'note' : 'notes'} to your goal`,
    });
  return options.sort((a, b) => b.share - a.share)[0] || null;
}
