// Describes what the app keeps on a learner's device: writes waiting to be sent, local study data and cached files.
// Pure functions over plain data, so the offline screen only has to draw them.
import { MIN, HOUR, DAY } from './time.js';

export function describeEntry(entry) {
  const key = String(entry.key || '');
  if (key.endsWith(':submit'))
    return {
      kind: 'quiz-submit',
      title: 'Quiz submission',
      note: 'Your final answers. They count once they reach the server.',
      risk: 'high',
    };
  if (key.startsWith('quiz:'))
    return {
      kind: 'quiz',
      title: 'Quiz answers',
      note: 'Saved answers for a quiz in progress.',
      risk: 'high',
    };
  if (key.startsWith('note:'))
    return {
      kind: 'note',
      title: entry.label ? `Note: ${entry.label}` : 'Class note',
      note: 'Your latest words, waiting to be saved.',
      risk: 'medium',
    };
  return {
    kind: 'other',
    title: entry.label || 'Pending change',
    note: 'A change waiting to be sent.',
    risk: 'low',
  };
}

export function ageText(ms) {
  const abs = Math.max(0, ms);
  if (abs < MIN) return 'just now';
  if (abs < HOUR) return `${Math.round(abs / MIN)} min ago`;
  if (abs < DAY) return `${Math.round(abs / HOUR)} h ago`;
  const d = Math.round(abs / DAY);
  return `${d} ${d === 1 ? 'day' : 'days'} ago`;
}

export function approxBytes(entry) {
  try {
    return new Blob([JSON.stringify(entry)]).size;
  } catch {
    return JSON.stringify(entry).length;
  }
}

export function formatBytes(n) {
  if (!Number.isFinite(n) || n < 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

// Entries are most at risk when they are old: a quiz that was never submitted can be too late to count.
export function stale(entry, now = Date.now(), limitMs = DAY) {
  return now - entry.at > limitMs;
}

export function summarize(entries, now = Date.now()) {
  const described = entries.map(e => ({
    ...e,
    ...describeEntry(e),
    ageMs: now - e.at,
    stale: stale(e, now),
    bytes: approxBytes(e),
  }));
  const order = { high: 0, medium: 1, low: 2 };
  described.sort((a, b) => order[a.risk] - order[b.risk] || a.at - b.at);
  return {
    items: described,
    count: described.length,
    bytes: described.reduce((s, e) => s + e.bytes, 0),
    staleCount: described.filter(e => e.stale).length,
    hasQuiz: described.some(e => e.kind === 'quiz' || e.kind === 'quiz-submit'),
    oldest: described.length ? Math.min(...described.map(e => e.at)) : null,
  };
}

export function usageText(estimate) {
  if (!estimate || !estimate.quota)
    return { pct: null, text: 'Storage use is not available in this browser.' };
  const pct = Math.round((1000 * estimate.usage) / estimate.quota) / 10;
  return { pct, text: `${formatBytes(estimate.usage)} used of ${formatBytes(estimate.quota)} (${pct}%)` };
}

// Keys this app writes to localStorage, so the screen can offer to clear exactly those and nothing else.
export const LOCAL_KEYS = [
  { key: 'lc_deck_v1', title: 'Flashcard deck', note: 'Your cards and how well you know them.' },
  {
    key: 'lc_learn_prefs_v1',
    title: 'Learning preferences',
    note: 'Captions, data saver and display choices on this device.',
  },
  {
    key: 'lc_reminders_fired_v1',
    title: 'Reminder history',
    note: 'Which reminders already showed, so they do not repeat.',
  },
  { key: 'lc_study_log_v1', title: 'Study log', note: 'Your study sessions and weekly goal progress.' },
  { key: 'lc_replay_seen_v1', title: 'Replay history', note: 'When you last watched each recording.' },
  { key: 'lc_onboarding_v1', title: 'Setup checklist', note: 'Which getting-started steps you finished.' },
];

export function localDataReport(store) {
  const rows = [];
  for (const k of LOCAL_KEYS) {
    let raw = null;
    try {
      raw = store.getItem(k.key);
    } catch {
      /* blocked */
    }
    if (raw !== null) rows.push({ ...k, bytes: raw.length * 2, present: true });
  }
  for (let i = 0; i < (store.length ?? 0); i++) {
    const name = store.key?.(i);
    if (name?.startsWith('lc_resume_')) {
      const row = rows.find(r => r.key === 'lc_resume_*');
      if (row) {
        row.count += 1;
        row.bytes += 20;
      } else
        rows.push({
          key: 'lc_resume_*',
          title: 'Replay positions',
          note: 'Where you stopped in each recording.',
          bytes: 20,
          count: 1,
          present: true,
        });
    }
  }
  return rows;
}

export function clearLocal(store, key) {
  if (key === 'lc_resume_*') {
    const names = [];
    for (let i = 0; i < (store.length ?? 0); i++) names.push(store.key(i));
    names.filter(n => n?.startsWith('lc_resume_')).forEach(n => store.removeItem(n));
    return names.filter(n => n?.startsWith('lc_resume_')).length;
  }
  if (!LOCAL_KEYS.some(k => k.key === key)) return 0;
  const had = store.getItem(key) !== null;
  store.removeItem(key);
  return had ? 1 : 0;
}
