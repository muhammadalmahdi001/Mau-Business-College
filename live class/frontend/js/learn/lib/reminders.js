// Class reminders that run in the page: work out which reminders are due, schedule one timer each,
// remember which ones already fired so a reload does not repeat them, and rebuild when a class moves.
// The notification itself is injected, so this file has no DOM and can be tested with a fake clock.
import { MIN, HOUR, DAY } from './time.js';

const FIRED_KEY = 'lc_reminders_fired_v1';

export function planReminders(
  sessions,
  { leadMin = 15, now = Date.now(), horizonMs = 36 * HOUR, fired = new Set() } = {},
) {
  return sessions
    .filter(s => !['cancelled', 'archived', 'ended'].includes(s.status) && s.plannedStart > now)
    .map(s => ({
      key: `${s.id}:${s.plannedStart}:${leadMin}`,
      sessionId: s.id,
      title: s.title,
      startsAt: s.plannedStart,
      fireAt: Math.max(s.plannedStart - leadMin * MIN, now),
      immediate: s.plannedStart - leadMin * MIN <= now,
    }))
    .filter(r => r.fireAt - now <= horizonMs && !fired.has(r.key))
    .sort((a, b) => a.fireAt - b.fireAt);
}

export function reminderText(r, now = Date.now(), clock = ts => new Date(ts).toISOString().slice(11, 16)) {
  const min = Math.max(0, Math.round((r.startsAt - now) / MIN));
  const lead = min <= 1 ? 'Your class is about to start' : `Your class starts in ${min} min`;
  return { title: lead, body: `${r.title} · ${clock(r.startsAt)}`, tag: r.key };
}

function readFired(storage, now) {
  try {
    const raw = JSON.parse(storage?.getItem(FIRED_KEY) || '{}');
    return Object.fromEntries(Object.entries(raw).filter(([, at]) => now - at < 2 * DAY));
  } catch {
    return {};
  }
}

export function createReminderScheduler({
  notify,
  now = () => Date.now(),
  setT = setTimeout,
  clearT = clearTimeout,
  storage = null,
  clock,
} = {}) {
  const timers = new Map();
  let fired = readFired(storage, now());

  const persist = () => {
    try {
      storage?.setItem(FIRED_KEY, JSON.stringify(fired));
    } catch {
      /* private mode: reminders still work for this page */
    }
  };

  function fire(r) {
    timers.delete(r.key);
    fired[r.key] = now();
    persist();
    notify(reminderText(r, now(), clock), r);
  }

  return {
    // Replace the schedule with the reminders for `sessions`. Returns the plan so a screen can show "next reminder".
    sync(sessions, { leadMin = 15, enabled = true } = {}) {
      const plan = enabled
        ? planReminders(sessions, { leadMin, now: now(), fired: new Set(Object.keys(fired)) })
        : [];
      const wanted = new Set(plan.map(r => r.key));
      for (const [key, id] of timers) {
        if (!wanted.has(key)) {
          clearT(id);
          timers.delete(key);
        }
      }
      for (const r of plan) {
        if (timers.has(r.key)) continue;
        timers.set(
          r.key,
          setT(() => fire(r), Math.max(0, r.fireAt - now())),
        );
      }
      return plan;
    },
    stop() {
      for (const id of timers.values()) clearT(id);
      timers.clear();
    },
    pending: () => timers.size,
    firedKeys: () => Object.keys(fired),
  };
}

export const FIRED_STORAGE_KEY = FIRED_KEY;
