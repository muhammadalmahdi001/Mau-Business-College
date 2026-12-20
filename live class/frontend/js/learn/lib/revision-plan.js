// A revision plan for one exam or CAT: which days are available, which topics to study on which day, a short
// recall of each topic two study days later, review days at the end, and a lighter last day. Deterministic, so the
// same inputs always give the same plan. No DOM and no network.
import { addDays, dayKey, startOfDay, zonedParts, DAY } from './time.js';

export const BLOCK_MAX = 50; // minutes of one sitting
export const RECALL_MIN = 10;
export const MIN_TOPIC_MIN = 20;

// Study days from tomorrow until the day before the exam, limited to the chosen weekdays (0 = Sunday ... 6 = Saturday).
export function availableDays({ now, examAt, weekdays, zone }) {
  const out = [];
  const last = addDays(startOfDay(examAt, zone), -1, zone);
  for (let d = addDays(startOfDay(now, zone), 1, zone); d <= last; d = addDays(d, 1, zone)) {
    if (weekdays.includes(zonedParts(d, zone).wd)) out.push(d);
  }
  return out;
}

// topics: [{ id, title, weight }] where weight is 1 (normal) or 2 (needs more time).
export function buildPlan({ topics, days, minutesPerDay = 60, reviewDays = 2, zone }) {
  const warnings = [];
  if (!topics.length)
    return { days: [], warnings: [{ text: 'Choose at least one topic.' }], totalMinutes: 0 };
  if (!days.length)
    return {
      days: [],
      warnings: [
        {
          text: 'There are no study days before the exam. Choose more days of the week or an exam that is further away.',
        },
      ],
      totalMinutes: 0,
    };
  if (minutesPerDay < MIN_TOPIC_MIN)
    warnings.push({
      text: '{n} minutes a day is very short. Aim for at least {min}.',
      vars: { n: minutesPerDay, min: MIN_TOPIC_MIN },
    });

  const plan = days.map(ts => ({ ts, key: dayKey(ts, zone), tasks: [], minutes: 0 }));
  const cap = i =>
    i === plan.length - 1 && plan.length > 2
      ? Math.max(MIN_TOPIC_MIN, Math.round(minutesPerDay / 2))
      : minutesPerDay;
  const room = i => cap(i) - plan[i].minutes;
  const add = (i, task) => {
    plan[i].tasks.push(task);
    plan[i].minutes += task.minutes;
  };

  // The last days are for review of everything; the final day is lighter. Short runs of days keep fewer review days.
  const review = Math.min(reviewDays, Math.max(0, plan.length - 1), Math.floor(plan.length / 2));
  const learnCount = plan.length - review;
  const learnIdx = Array.from({ length: learnCount }, (_, i) => i);

  // Learning time: split the learning days' capacity between topics by weight.
  const capacity = learnIdx.reduce((s, i) => s + cap(i) - (i >= 2 ? RECALL_MIN : 0), 0);
  const totalWeight = topics.reduce((s, t) => s + (t.weight || 1), 0);
  const want = topics.map(t => ({
    t,
    minutes: Math.max(MIN_TOPIC_MIN, Math.round((((t.weight || 1) / totalWeight) * capacity) / 5) * 5),
  }));
  const needed = want.reduce((s, w) => s + w.minutes, 0);
  if (needed > capacity)
    warnings.push({
      text: 'There is time for about {have} minutes of new study but the topics need about {need}. Add study days or minutes per day, or leave out a topic.',
      vars: { have: capacity, need: needed },
    });

  // Fill the learning days in topic order, in sittings of at most BLOCK_MAX minutes. A topic never has two sittings on
  // the same day, and from the third day on ten minutes are kept free for a recall of an earlier topic.
  const learnRoom = i => room(i) - (i >= 2 ? RECALL_MIN : 0);
  const firstDay = new Map();
  let cursor = 0;
  for (const w of want) {
    let left = w.minutes;
    while (left > 0) {
      while (cursor < learnCount && learnRoom(cursor) < 10) cursor += 1;
      let di = cursor;
      while (
        di < learnCount &&
        (learnRoom(di) < 10 || plan[di].tasks.some(t => t.kind === 'learn' && t.topicId === w.t.id))
      )
        di += 1;
      if (di >= learnCount) break;
      const m = Math.min(left, learnRoom(di), BLOCK_MAX);
      add(di, { kind: 'learn', topicId: w.t.id, title: w.t.title, minutes: m });
      if (!firstDay.has(w.t.id)) firstDay.set(w.t.id, di);
      left -= m;
    }
    if (left > 0)
      warnings.push({
        text: '"{title}" did not fully fit: {n} minutes are left over.',
        vars: { title: w.t.title, n: left },
      });
  }

  // Spaced recall: ten minutes, at least two study days after the first sitting, on a learning day with room.
  for (const [id, i0] of firstDay) {
    const title = topics.find(t => t.id === id).title;
    for (let j = i0 + 2; j < learnCount; j++) {
      if (room(j) >= RECALL_MIN) {
        add(j, { kind: 'recall', topicId: id, title, minutes: RECALL_MIN });
        break;
      }
    }
  }

  // Review days: every topic gets a share of the day.
  for (let i = learnCount; i < plan.length; i++) {
    const share = Math.max(5, Math.floor(cap(i) / topics.length / 5) * 5);
    for (const t of topics)
      if (room(i) >= share) add(i, { kind: 'review', topicId: t.id, title: t.title, minutes: share });
  }
  if (plan.length > 2)
    plan[plan.length - 1].tasks.push({
      kind: 'rest',
      title: 'Sleep well and eat before the exam. No new topics.',
      minutes: 0,
    });

  return { days: plan, warnings, totalMinutes: plan.reduce((s, d) => s + d.minutes, 0) };
}

export const KIND_WORD = { learn: 'Study', recall: 'Recall', review: 'Review', rest: 'Rest' };

export function planToText(plan, title, fmtDay) {
  const lines = [`Revision plan for ${title}`, ''];
  for (const d of plan.days) {
    lines.push(fmtDay(d.ts));
    for (const t of d.tasks)
      lines.push(t.minutes ? `  ${KIND_WORD[t.kind]}: ${t.title} (${t.minutes} min)` : `  ${t.title}`);
    lines.push('');
  }
  return lines.join('\n');
}

// All-day calendar events, one per study day, listing the tasks.
export function planToIcs(plan, title, { now = Date.now(), uidBase = 'revision' } = {}) {
  const esc = s =>
    String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  const date = ts => new Date(ts + 3 * 3600000).toISOString().slice(0, 10).replace(/-/g, '');
  const stamp = new Date(now)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MAU Business College//Live Class//EN'];
  plan.days.forEach((d, i) => {
    const body = d.tasks
      .map(t => (t.minutes ? `${KIND_WORD[t.kind]}: ${t.title} (${t.minutes} min)` : t.title))
      .join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uidBase}-${i}@measur-live`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${date(d.ts)}`,
      `DTEND;VALUE=DATE:${date(d.ts + DAY)}`,
      `SUMMARY:${esc(`Revise: ${title}`)}`,
      `DESCRIPTION:${esc(body)}`,
      'END:VEVENT',
    );
  });
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

export const summarize = plan => ({
  days: plan.days.length,
  minutes: plan.totalMinutes,
  learn: plan.days.reduce((s, d) => s + d.tasks.filter(t => t.kind === 'learn').length, 0),
  recall: plan.days.reduce((s, d) => s + d.tasks.filter(t => t.kind === 'recall').length, 0),
  review: plan.days.reduce((s, d) => s + d.tasks.filter(t => t.kind === 'review').length, 0),
});
