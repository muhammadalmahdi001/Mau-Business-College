// Replay library logic: which recordings are new, in progress or watched (from the position kept on this device),
// what to "continue watching", filters, sorting and grouping by week. No DOM.
import { zonedParts, weekStart, addDays, dayKey } from './time.js';

export const resumeKey = rid => `lc_resume_${rid}`;

export function readResume(store, rid) {
  try {
    const v = parseInt(store?.getItem(resumeKey(rid)) ?? '', 10);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  } catch {
    return 0;
  }
}

// State from the saved position and the length. A recording within the last 90 seconds, or past 92%, counts as watched.
export function stateOf(positionSec, durationSec) {
  if (!positionSec || positionSec < 10) return 'new';
  if (!durationSec) return 'progress';
  if (positionSec >= durationSec * 0.92 || durationSec - positionSec <= 90) return 'watched';
  return 'progress';
}

export const percent = (positionSec, durationSec) =>
  durationSec ? Math.min(100, Math.round((100 * positionSec) / durationSec)) : 0;

// items: [{ sessionId, recId, title, at, durationSec }]. Adds position, state and percent.
export function annotate(items, store) {
  return items.map(i => {
    const pos = readResume(store, i.recId);
    return { ...i, positionSec: pos, state: stateOf(pos, i.durationSec), pct: percent(pos, i.durationSec) };
  });
}

// Recordings being watched, the one touched most recently first. Needs a map of recId -> last-seen time to order well;
// without it the newest class comes first.
export function continueWatching(items, lastSeen = {}) {
  return items
    .filter(i => i.state === 'progress')
    .sort((a, b) => (lastSeen[b.recId] || b.at) - (lastSeen[a.recId] || a.at))
    .slice(0, 3);
}

export function applyFilter(items, { state = 'all', q = '' } = {}) {
  const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter(
    i => (state === 'all' || i.state === state) && words.every(w => i.title.toLowerCase().includes(w)),
  );
}

export const sortItems = (items, order = 'newest') =>
  [...items].sort((a, b) => (order === 'oldest' ? a.at - b.at : b.at - a.at));

export function groupByWeek(items, zone, now = Date.now()) {
  const thisWeek = weekStart(now, zone);
  const lastWeek = addDays(thisWeek, -7, zone);
  const groups = new Map();
  for (const i of items) {
    const ws = weekStart(i.at, zone);
    const key = dayKey(ws, zone);
    const label =
      ws === thisWeek ? 'This week' : ws === lastWeek ? 'Last week' : `Week of ${dayKey(ws, zone)}`;
    if (!groups.has(key)) groups.set(key, { key, label, start: ws, items: [] });
    groups.get(key).items.push(i);
  }
  return [...groups.values()].sort((a, b) => b.start - a.start);
}

export function counts(items) {
  const c = { all: items.length, new: 0, progress: 0, watched: 0 };
  for (const i of items) c[i.state] += 1;
  return c;
}

export function totalWatchLeftMin(items) {
  return Math.round(
    items
      .filter(i => i.state !== 'watched')
      .reduce((s, i) => s + Math.max(0, (i.durationSec || 0) - i.positionSec), 0) / 60,
  );
}

export { zonedParts };
