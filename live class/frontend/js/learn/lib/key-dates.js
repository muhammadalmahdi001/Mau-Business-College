// Key dates: how close each one is, in which group it belongs, what comes next, and whether a draft is valid.
// No DOM and no network.
import { DAY, dayKey, startOfDay, round1 } from './time.js';

export const KIND_LABEL = { exam: 'Exam', cat: 'CAT', assignment: 'Assignment', other: 'Other' };
export const KINDS = Object.keys(KIND_LABEL);

// Whole days from today (in the college's zone) to the date. Negative means it has passed.
export function daysUntil(at, now, zone) {
  return Math.round((startOfDay(at, zone) - startOfDay(now, zone)) / DAY);
}

export function urgency(item, now, zone) {
  if (item.done) return 'done';
  if (item.at < now && daysUntil(item.at, now, zone) < 0) return 'overdue';
  const d = daysUntil(item.at, now, zone);
  if (d <= 0) return 'today';
  if (d <= 3) return 'soon';
  if (d <= 7) return 'week';
  return 'later';
}

// The wording as a translatable template plus its number: { text: 'In {n} days', n: 8 }.
export function countdownParts(item, now, zone) {
  if (item.done) return { text: 'Done' };
  const d = daysUntil(item.at, now, zone);
  if (d < 0) return d === -1 ? { text: 'Yesterday' } : { text: '{n} days ago', n: -d };
  if (d === 0) return { text: 'Today' };
  if (d === 1) return { text: 'Tomorrow' };
  if (d < 14) return { text: 'In {n} days', n: d };
  if (d < 60) return { text: 'In {n} weeks', n: Math.round(d / 7) };
  return { text: 'In {n} months', n: Math.round(d / 30) };
}

export function countdownLabel(item, now, zone) {
  const p = countdownParts(item, now, zone);
  return p.text.replace('{n}', p.n);
}

export const sortDates = (list, now, zone) =>
  [...list].sort((a, b) => {
    const ua = urgency(a, now, zone) === 'done';
    const ub = urgency(b, now, zone) === 'done';
    return ua - ub || (ua ? b.at - a.at : a.at - b.at);
  });

const GROUPS = [
  { id: 'overdue', title: 'Overdue' },
  { id: 'today', title: 'Today' },
  { id: 'week', title: 'This week' },
  { id: 'later', title: 'Later' },
  { id: 'done', title: 'Done' },
];

export function groupDates(list, now, zone) {
  const buckets = Object.fromEntries(GROUPS.map(g => [g.id, []]));
  for (const item of sortDates(list, now, zone)) {
    const u = urgency(item, now, zone);
    buckets[u === 'soon' ? 'week' : u].push({ ...item, urgency: u });
  }
  return GROUPS.map(g => ({ ...g, items: buckets[g.id] })).filter(g => g.items.length);
}

// The nearest dates that are still ahead and not done.
export function nextUp(list, now, zone, n = 3) {
  return sortDates(list, now, zone)
    .filter(i => !i.done && daysUntil(i.at, now, zone) >= 0)
    .slice(0, n);
}

// Combine a calendar day and a clock time typed by the learner into a timestamp in the college's zone.
export function combine(dateText, timeText, zoneTime) {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText || '');
  if (!d) return null;
  const t = /^(\d{1,2}):(\d{2})$/.exec(timeText || '09:00');
  if (!t || +t[1] > 23 || +t[2] > 59) return null;
  return zoneTime({ y: +d[1], m: +d[2], d: +d[3], hh: +t[1], mm: +t[2] });
}

export function validateDraft({ title, kind, at }, now) {
  const errors = [];
  if (!String(title || '').trim()) errors.push('Give it a name.');
  else if (title.trim().length > 80) errors.push('Keep the name under 80 characters.');
  if (!KINDS.includes(kind)) errors.push('Choose what kind of date it is.');
  if (!Number.isFinite(at)) errors.push('Choose a valid date and time.');
  else if (at < now - 365 * DAY) errors.push('That date is more than a year ago.');
  else if (at > now + 730 * DAY) errors.push('That date is more than two years away.');
  return errors;
}

// How many days of study per outstanding item are left before the nearest exam, for a gentle planning line.
export function paceLine(list, now, zone) {
  const exams = nextUp(
    list.filter(i => i.kind === 'exam' || i.kind === 'cat'),
    now,
    zone,
    1,
  );
  if (!exams.length) return null;
  const d = daysUntil(exams[0].at, now, zone);
  if (d === 0) return `${exams[0].title} is today. Good luck.`;
  if (d > 60)
    return `${exams[0].title} is ${round1(d / 7)} weeks away. A little each week is enough for now.`;
  return `${exams[0].title} is in ${d} ${d === 1 ? 'day' : 'days'}. That is about ${Math.max(1, Math.round((d / 7) * 5))} study days if you rest at weekends.`;
}

export { dayKey };
