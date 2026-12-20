// Where a class is in its life for one learner, and what is worth doing about it right now. The checklist is built
// from facts passed in (nothing is fetched here), so the same rules are tested without a browser.
import { MIN, HOUR } from './time.js';

export function phaseOf(s, now = Date.now()) {
  if (s.status === 'cancelled') return 'cancelled';
  if (s.status === 'ended' || s.status === 'archived') return 'after';
  if (s.status === 'live' || s.status === 'paused') return 'live';
  const until = s.plannedStart - now;
  if (until <= 15 * MIN) return 'starting';
  if (until <= 24 * HOUR) return 'soon';
  return 'later';
}

export const PHASE_TITLE = {
  later: 'Get ready',
  soon: 'Get ready for tomorrow',
  starting: 'Starting soon',
  live: 'Happening now',
  after: 'After the class',
  cancelled: 'This class is cancelled',
};

// facts: { outcomes, materials, netTested, deviceChecked, hasNote, recordings, quizzes, feedbackDone, glossary, attendance }
export function checklist(phase, f) {
  const item = (id, title, text, href, done, cta, vars = {}) => ({
    id,
    title,
    text,
    href,
    done: !!done,
    cta,
    vars,
  });
  if (phase === 'cancelled')
    return [
      item(
        'schedule',
        'See your other classes',
        'Your trainer may have moved this one.',
        '#/schedule',
        false,
        'Open schedule',
      ),
    ];
  if (phase === 'live') {
    return [
      item('join', 'Join the class', 'The room is open now.', null, false, 'Join'),
      item('notes', 'Take notes while you listen', 'Notes save as you type.', null, f.hasNote, 'Open notes'),
    ];
  }
  if (phase === 'after') {
    const list = [];
    if (f.attendance === 'absent')
      list.push(
        item(
          'missed',
          'You missed this class',
          'Catch up with the study sheet and the replay, and check how it affects your attendance.',
          '#/progress',
          false,
          'Open my progress',
        ),
      );
    list.push(
      item(
        'sheet',
        'Read the study sheet',
        f.glossary
          ? '{n} key terms and the outcomes covered.'
          : 'Outcomes covered and notes your trainer shared.',
        null,
        false,
        'Open study sheet',
        { n: f.glossary },
      ),
    );
    if (f.recordings > 0)
      list.push(item('replay', 'Watch the replay', 'Skip to the parts you missed.', null, false, 'Watch'));
    list.push(
      item(
        'note',
        'Write down what you learned',
        f.hasNote ? 'You have a note for this class.' : 'Three lines is enough.',
        null,
        f.hasNote,
        'Open notes',
      ),
    );
    if (f.quizzes?.some(q => q.attempted && q.status === 'closed'))
      list.push(
        item(
          'review',
          'Review your quiz answers',
          'See what you got right and wrong.',
          '#/quizzes',
          false,
          'Open quizzes',
        ),
      );
    if (f.glossary > 0)
      list.push(
        item(
          'cards',
          'Practise the key terms',
          'Add them to your flashcards.',
          '#/flashcards',
          false,
          'Open flashcards',
        ),
      );
    if (!f.feedbackDone)
      list.push(
        item(
          'feedback',
          'Give feedback',
          'Under a minute, and it helps your trainer.',
          null,
          false,
          'Open form',
        ),
      );
    return list;
  }
  const list = [
    item(
      'device',
      'Check your camera and microphone',
      'Do it now, not when the class starts.',
      '#/ready',
      f.deviceChecked,
      'Check my device',
    ),
    item(
      'net',
      'Test your connection',
      'It tells you whether to use video or sound only.',
      '#/connection',
      f.netTested,
      'Run the test',
    ),
  ];
  if (f.outcomes > 0)
    list.push(
      item(
        'outcomes',
        f.outcomes === 1 ? 'Read the learning outcome' : 'Read the {n} learning outcomes',
        'Knowing the goal helps you listen for it.',
        null,
        false,
        'See outcomes',
        { n: f.outcomes },
      ),
    );
  if (f.materials > 0)
    list.push(
      item(
        'materials',
        f.materials === 1 ? 'Look at the file for this class' : 'Look at the {n} files for this class',
        'Open them before class so you can follow along.',
        null,
        false,
        'See files',
        { n: f.materials },
      ),
    );
  list.push(
    item(
      'reminder',
      'Add it to your calendar',
      'An alert comes before it starts.',
      null,
      false,
      'Add to calendar',
    ),
  );
  return list;
}

export function progress(items) {
  const done = items.filter(i => i.done).length;
  return { done, total: items.length, pct: items.length ? Math.round((100 * done) / items.length) : 0 };
}

// A single-event calendar file for one class (the planner builds the multi-class version).
export function icsForClass(s, { now = Date.now(), alarmMin = 15, origin = '' } = {}) {
  const stamp = ts =>
    new Date(ts)
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '');
  const esc = t =>
    String(t ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r?\n/g, '\\n');
  return (
    [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//MAU Business College//Live Class//EN',
      'BEGIN:VEVENT',
      `UID:${s.id}@measur-live`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(s.plannedStart)}`,
      `DTEND:${stamp(s.plannedEnd ?? s.plannedStart + (s.durationMin || 60) * MIN)}`,
      `SUMMARY:${esc(s.title)}`,
      'LOCATION:MAU Business College Live Class (online)',
      ...(origin ? [`URL:${origin}/#/classes/${s.id}`] : []),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${esc(s.title)} starts soon`,
      `TRIGGER:-PT${alarmMin}M`,
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n') + '\r\n'
  );
}
