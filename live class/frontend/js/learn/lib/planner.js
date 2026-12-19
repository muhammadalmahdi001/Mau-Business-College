// Planner maths: week and month grids, grouping, clash detection, a day layout for overlapping classes,
// and an iCalendar file for several classes at once. No DOM, so it is unit-tested in Node.
import {
  MIN,
  zonedParts,
  zonedTime,
  startOfDay,
  addDays,
  dayKey,
  weekStart,
  minutesOfDay,
  clamp,
} from './time.js';

export const isActive = s => !['cancelled', 'archived'].includes(s.status);

export function weekDays(anchor, zone, startsOn = 1) {
  const first = weekStart(anchor, zone, startsOn);
  return Array.from({ length: 7 }, (_, i) => {
    const ts = addDays(first, i, zone);
    const p = zonedParts(ts, zone);
    return { ts, key: dayKey(ts, zone), day: p.d, wd: p.wd };
  });
}

// Up to six weeks of seven days covering the month of `anchor`; a trailing week with no day in the month is dropped.
export function monthGrid(anchor, zone, now = Date.now(), startsOn = 1) {
  const p = zonedParts(anchor, zone);
  const first = zonedTime({ y: p.y, m: p.m, d: 1 }, zone);
  const gridStart = weekStart(first, zone, startsOn);
  const todayKey = dayKey(now, zone);
  const weeks = [];
  for (let w = 0; w < 6; w++) {
    const row = [];
    for (let i = 0; i < 7; i++) {
      const ts = addDays(gridStart, w * 7 + i, zone);
      const q = zonedParts(ts, zone);
      row.push({
        ts,
        key: dayKey(ts, zone),
        day: q.d,
        inMonth: q.m === p.m,
        isToday: dayKey(ts, zone) === todayKey,
      });
    }
    if (row.some(c => c.inMonth)) weeks.push(row);
  }
  return weeks;
}

export function shiftMonth(anchor, delta, zone) {
  const p = zonedParts(anchor, zone);
  return zonedTime({ y: p.y, m: p.m + delta, d: 1, hh: 12 }, zone);
}

export function groupByDay(sessions, zone) {
  const map = new Map();
  for (const s of sessions) {
    const key = dayKey(s.plannedStart, zone);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(s);
  }
  for (const list of map.values())
    list.sort((a, b) => a.plannedStart - b.plannedStart || a.plannedEnd - b.plannedEnd);
  return map;
}

// Map of session id to the ids it overlaps with. Cancelled classes never clash.
export function findClashes(sessions) {
  const live = sessions.filter(isActive).sort((a, b) => a.plannedStart - b.plannedStart);
  const out = new Map();
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i];
      const b = live[j];
      if (b.plannedStart >= a.plannedEnd) break;
      if (a.id === b.id) continue;
      out.set(a.id, [...(out.get(a.id) || []), b.id]);
      out.set(b.id, [...(out.get(b.id) || []), a.id]);
    }
  }
  return out;
}

// Positions for a day column: top and height in percent of the visible hours, plus a column index so that
// overlapping classes sit side by side instead of on top of each other.
export function layoutDay(sessions, { startHour = 7, endHour = 20, zone } = {}) {
  const total = (endHour - startHour) * 60;
  const items = sessions
    .filter(isActive)
    .sort((a, b) => a.plannedStart - b.plannedStart || a.plannedEnd - b.plannedEnd);
  const out = [];
  let cluster = [];
  let clusterEnd = -Infinity;
  let colEnds = [];
  const flush = () => {
    if (!cluster.length) return;
    const cols = Math.max(...cluster.map(c => c.col)) + 1;
    for (const c of cluster) out.push({ ...c, cols });
    cluster = [];
  };
  for (const s of items) {
    if (s.plannedStart >= clusterEnd) {
      flush();
      colEnds = [];
      clusterEnd = -Infinity;
    }
    let col = colEnds.findIndex(end => end <= s.plannedStart);
    if (col < 0) col = colEnds.length;
    colEnds[col] = s.plannedEnd;
    clusterEnd = Math.max(clusterEnd, s.plannedEnd);
    const startMin = minutesOfDay(s.plannedStart, zone) - startHour * 60;
    const dur = Math.round((s.plannedEnd - s.plannedStart) / MIN);
    const top = clamp((startMin / total) * 100, 0, 98);
    const height = clamp((dur / total) * 100, 3, 100 - top);
    cluster.push({ session: s, col, top, height });
  }
  flush();
  return out;
}

export function nextSession(sessions, now = Date.now()) {
  return (
    sessions
      .filter(s => isActive(s) && s.status !== 'ended' && s.plannedEnd > now)
      .sort((a, b) => a.plannedStart - b.plannedStart)[0] || null
  );
}

// The hours that need to be visible for a set of classes, never fewer than 08:00 to 17:00.
export function visibleHours(sessions, zone, { min = 8, max = 17 } = {}) {
  let lo = min;
  let hi = max;
  for (const s of sessions.filter(isActive)) {
    lo = Math.min(lo, Math.floor(minutesOfDay(s.plannedStart, zone) / 60));
    hi = Math.max(hi, Math.ceil(minutesOfDay(s.plannedEnd, zone) / 60));
  }
  return { startHour: clamp(lo, 0, 23), endHour: clamp(hi, 1, 24) };
}

const escapeIcs = s =>
  String(s ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');

const icsStamp = ts =>
  new Date(ts)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');

// RFC 5545: lines are folded at 75 octets, continuation lines start with one space.
export function foldLine(line) {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > 75) {
      out.push(cur);
      cur = ' ';
      bytes = 1;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join('\r\n');
}

export function toIcs(
  sessions,
  { now = Date.now(), alarmMin = 15, origin = '', calendarName = 'MAU Business College live classes' } = {},
) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//MAU Business College//Live Class//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcs(calendarName)}`,
  ];
  for (const s of sessions.filter(isActive)) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${s.id}@measur-live`,
      `DTSTAMP:${icsStamp(now)}`,
      `DTSTART:${icsStamp(s.plannedStart)}`,
      `DTEND:${icsStamp(s.plannedEnd)}`,
      `SUMMARY:${escapeIcs(s.title)}`,
      `DESCRIPTION:${escapeIcs(`Live class for ${s.cohortId || 'your cohort'}. Open the class page to join.`)}`,
      'LOCATION:MAU Business College Live Class (online)',
      ...(origin ? [`URL:${origin}/#/classes/${s.id}`] : []),
      'STATUS:CONFIRMED',
    );
    if (alarmMin > 0)
      lines.push(
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeIcs(s.title)} starts soon`,
        `TRIGGER:-PT${alarmMin}M`,
        'END:VALARM',
      );
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

// Count of classes and hours in a set, for the planner's summary line.
export function loadSummary(sessions) {
  const live = sessions.filter(isActive);
  const minutes = live.reduce((sum, s) => sum + Math.round((s.plannedEnd - s.plannedStart) / MIN), 0);
  return {
    classes: live.length,
    hours: Math.round((minutes / 60) * 10) / 10,
    clashes: new Set([...findClashes(live).keys()]).size,
  };
}

export { startOfDay };
