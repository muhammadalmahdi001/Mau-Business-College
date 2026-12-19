// Getting-started checklist for a new learner. Each step is finished either by something the app can see
// (a note exists, a connection test was run) or by the learner marking it. No DOM, no network.

export const ONBOARDING_KEY = 'lc_onboarding_v1';

export const STEPS = [
  {
    id: 'device',
    title: 'Check your camera and microphone',
    why: 'Do this once, before your first class, so you are not fixing it while the class starts.',
    href: '#/ready',
    cta: 'Check my device',
    auto: false,
  },
  {
    id: 'connection',
    title: 'Test your connection',
    why: 'It tells you whether to use full video, data saver or sound only.',
    href: '#/connection',
    cta: 'Run the test',
    auto: 'net',
  },
  {
    id: 'preferences',
    title: 'Choose your language and display',
    why: 'Pick Kiswahili or English, larger text, high contrast, and captions if they help you.',
    href: '#/preferences',
    cta: 'Open preferences',
    auto: 'prefs',
  },
  {
    id: 'reminders',
    title: 'Turn on class reminders',
    why: 'A reminder before each class means you are never late by mistake.',
    href: '#/plan',
    cta: 'Open the planner',
    auto: 'reminders',
  },
  {
    id: 'note',
    title: 'Write your first note',
    why: 'Notes you write in or after class are private and easy to find again.',
    href: '#/notes',
    cta: 'Open my notes',
    auto: 'notes',
  },
  {
    id: 'goal',
    title: 'Set a weekly goal',
    why: 'A small goal you can keep helps more than a big one you cannot.',
    href: '#/week',
    cta: 'Set a goal',
    auto: 'goal',
  },
];

export const parseState = raw => {
  try {
    const v = JSON.parse(raw || '{}');
    return { done: v.done && typeof v.done === 'object' ? v.done : {}, dismissed: !!v.dismissed };
  } catch {
    return { done: {}, dismissed: false };
  }
};

// signals: what the app can see. { netTests, prefsSaved, notificationsGranted, reminders, notes, goals }
export function evaluate(state, signals = {}) {
  const auto = {
    net: (signals.netTests || 0) > 0,
    prefs: !!signals.prefsSaved,
    reminders: signals.reminders === true && signals.notificationsGranted === true,
    notes: (signals.notes || 0) > 0,
    goal: Object.values(signals.goals || {}).some(v => v !== null && v !== undefined),
  };
  const steps = STEPS.map(s => ({
    ...s,
    done: !!state.done[s.id] || (s.auto ? !!auto[s.auto] : false),
    byApp: s.auto ? !!auto[s.auto] : false,
  }));
  const doneCount = steps.filter(s => s.done).length;
  return {
    steps,
    doneCount,
    total: steps.length,
    complete: doneCount === steps.length,
    next: steps.find(s => !s.done) || null,
    pct: Math.round((100 * doneCount) / steps.length),
  };
}

export const mark = (state, id, value = true) =>
  STEPS.some(s => s.id === id) ? { ...state, done: { ...state.done, [id]: value } } : state;
export const dismiss = state => ({ ...state, dismissed: true });
export const restore = state => ({ ...state, dismissed: false });

// The hub shows the card only to people who still have something to do and have not hidden it.
export const shouldShowCard = (state, result) => !state.dismissed && !result.complete;
