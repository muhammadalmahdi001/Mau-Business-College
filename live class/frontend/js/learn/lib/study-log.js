// Study time kept on the learner's own device: a focus timer (work and break rounds), a log of finished sessions,
// totals for a week, a daily streak, and progress against a weekly goal. No DOM, no timers of its own.
import { MIN, DAY, dayKey, addDays, weekStart, zonedParts, round1, clamp } from './time.js';

export const LOG_KEY = 'lc_study_log_v1';
const MAX_ENTRIES = 1000;

// ---------- the focus timer as a state machine ----------
export const DEFAULT_PLAN = { workMin: 25, shortMin: 5, longMin: 15, rounds: 4 };

export function cleanPlan(p = {}) {
  const n = (v, lo, hi, d) => (Number.isFinite(+v) ? clamp(Math.round(+v), lo, hi) : d);
  return {
    workMin: n(p.workMin, 5, 120, 25),
    shortMin: n(p.shortMin, 1, 30, 5),
    longMin: n(p.longMin, 5, 60, 15),
    rounds: n(p.rounds, 1, 8, 4),
  };
}

export function createTimer(planInput = {}) {
  const plan = cleanPlan({ ...DEFAULT_PLAN, ...planInput });
  let phase = 'work'; // work | short | long
  let round = 1;
  let running = false;
  let startedAt = 0;
  let elapsedBefore = 0; // ms already used in this phase before the last start
  let workMs = 0; // focused ms in this cycle, for logging

  const lengthMs = ph => (ph === 'work' ? plan.workMin : ph === 'short' ? plan.shortMin : plan.longMin) * MIN;
  const used = now => elapsedBefore + (running ? now - startedAt : 0);
  const nextPhase = () => {
    if (phase === 'work') return round >= plan.rounds ? 'long' : 'short';
    return 'work';
  };

  function finish(now, spent) {
    if (phase === 'work') workMs += spent;
    const finished = phase;
    const workMinutes = finished === 'work' ? Math.round(workMs / MIN) : 0;
    const next = nextPhase();
    if (finished === 'work') workMs = 0;
    else if (finished === 'short') round += 1;
    else round = 1;
    phase = next;
    elapsedBefore = 0;
    startedAt = now;
    return { finished, next, workMinutes };
  }

  return {
    plan,
    start(now) {
      if (running) return;
      running = true;
      startedAt = now;
    },
    pause(now) {
      if (!running) return;
      const spent = now - startedAt;
      elapsedBefore += spent;
      if (phase === 'work') workMs += spent;
      running = false;
    },
    reset() {
      phase = 'work';
      round = 1;
      running = false;
      elapsedBefore = 0;
      workMs = 0;
    },
    // Returns null while the phase is still running, or { finished, next, workMinutes } when it ends.
    tick(now) {
      if (!running) return null;
      const total = lengthMs(phase);
      if (used(now) < total) return null;
      return finish(now, total - elapsedBefore);
    },
    // End the current phase now. Only the time actually spent in a work phase counts as focus time.
    skip(now) {
      return finish(now, Math.max(0, used(now) - elapsedBefore));
    },
    remainingMs: now => Math.max(0, lengthMs(phase) - used(now)),
    progress: now => clamp(used(now) / lengthMs(phase), 0, 1),
    state: () => ({ phase, round, running, rounds: plan.rounds }),
    // Minutes focused so far that have not been logged yet (a paused or running work phase).
    pendingWorkMin: now => Math.round((workMs + (running && phase === 'work' ? now - startedAt : 0)) / MIN),
    takePendingWorkMin(now) {
      const m = Math.round((workMs + (running && phase === 'work' ? now - startedAt : 0)) / MIN);
      workMs = 0;
      if (running && phase === 'work') {
        elapsedBefore += now - startedAt;
        startedAt = now;
      }
      return m;
    },
  };
}

// ---------- the log ----------
export function parseLog(raw) {
  try {
    const v = JSON.parse(raw || '[]');
    return Array.isArray(v)
      ? v.filter(e => Number.isFinite(e.at) && Number.isFinite(e.minutes) && e.minutes > 0)
      : [];
  } catch {
    return [];
  }
}

export function addEntry(log, { at, minutes, topic = '', sessionId = null }) {
  const m = Math.round(minutes);
  if (!(m > 0)) return log;
  const next = [
    ...log,
    { id: `${at}-${log.length}`, at, minutes: m, topic: String(topic).slice(0, 80), sessionId },
  ];
  return next.slice(-MAX_ENTRIES);
}

export function removeEntry(log, id) {
  return log.filter(e => e.id !== id);
}

export function weekEntries(log, anchor, zone) {
  const start = weekStart(anchor, zone);
  const end = addDays(start, 7, zone);
  return log.filter(e => e.at >= start && e.at < end);
}

export const totalMinutes = entries => entries.reduce((s, e) => s + e.minutes, 0);

// Minutes per day for the seven days of the week of `anchor`, Monday first.
export function dailyMinutes(log, anchor, zone) {
  const start = weekStart(anchor, zone);
  const byDay = new Map();
  for (const e of log) byDay.set(dayKey(e.at, zone), (byDay.get(dayKey(e.at, zone)) || 0) + e.minutes);
  return Array.from({ length: 7 }, (_, i) => {
    const ts = addDays(start, i, zone);
    const p = zonedParts(ts, zone);
    return { ts, key: dayKey(ts, zone), wd: p.wd, minutes: byDay.get(dayKey(ts, zone)) || 0 };
  });
}

// Days in a row, ending today or yesterday, with at least `minMinutes` of study.
export function studyStreak(log, now, zone, minMinutes = 10) {
  const byDay = new Map();
  for (const e of log) byDay.set(dayKey(e.at, zone), (byDay.get(dayKey(e.at, zone)) || 0) + e.minutes);
  let day = now;
  if ((byDay.get(dayKey(day, zone)) || 0) < minMinutes) day = addDays(day, -1, zone);
  let n = 0;
  while ((byDay.get(dayKey(day, zone)) || 0) >= minMinutes) {
    n += 1;
    day = addDays(day, -1, zone);
  }
  return n;
}

export function byTopic(entries) {
  const m = new Map();
  for (const e of entries) m.set(e.topic || 'General', (m.get(e.topic || 'General') || 0) + e.minutes);
  return [...m.entries()]
    .map(([topic, minutes]) => ({ topic, minutes }))
    .sort((a, b) => b.minutes - a.minutes);
}

export function goalProgress(done, goal) {
  if (!goal) return { pct: null, left: null, met: false };
  return {
    pct: Math.min(100, round1((100 * done) / goal)),
    left: Math.max(0, goal - done),
    met: done >= goal,
  };
}

export function fmtMinutes(m) {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h ? (r ? `${h} h ${r} min` : `${h} h`) : `${r} min`;
}

export const dayLetters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
export { DAY };
