// Attendance calendar and trends from the per-class history the server sends. No DOM.
import { DAY, dayKey, addDays, weekStart, zonedParts, round1, clamp } from './time.js';

export const ATTENDED = ['present', 'late', 'left_early'];

// When two classes fall on the same day the day shows the better of the two outcomes.
const RANK = { present: 5, late: 4, left_early: 3, excused: 2, absent: 1 };

export function buildHeat(perClass, { weeks = 12, now = Date.now(), zone, startsOn = 1 } = {}) {
  const byDay = new Map();
  for (const c of perClass) {
    const key = dayKey(c.date, zone);
    const cur = byDay.get(key);
    if (!cur || (RANK[c.status] || 0) > (RANK[cur.status] || 0))
      byDay.set(key, { ...c, classes: (cur?.classes || 0) + 1 });
    else cur.classes += 1;
  }
  const last = weekStart(now, zone, startsOn);
  const first = addDays(last, -(weeks - 1) * 7, zone);
  const rows = [];
  for (let w = 0; w < weeks; w++) {
    const row = [];
    for (let d = 0; d < 7; d++) {
      const ts = addDays(first, w * 7 + d, zone);
      const key = dayKey(ts, zone);
      const hit = byDay.get(key);
      row.push({
        ts,
        key,
        day: zonedParts(ts, zone).d,
        future: ts > now,
        status: hit?.status || null,
        title: hit?.title || null,
        classes: hit?.classes || 0,
        lateMin: hit?.lateMin ?? null,
      });
    }
    rows.push(row);
  }
  return rows;
}

export function monthLabelsFor(rows, zone, locale = 'en-GB') {
  return rows.map((row, i) => {
    const p = zonedParts(row[0].ts, zone);
    const prev = i ? zonedParts(rows[i - 1][0].ts, zone) : null;
    return !prev || prev.m !== p.m
      ? new Intl.DateTimeFormat(locale, { timeZone: zone, month: 'short' }).format(new Date(row[0].ts))
      : '';
  });
}

export function monthlyRates(perClass, zone) {
  const buckets = new Map();
  for (const c of perClass.filter(x => x.status && x.status !== 'excused')) {
    const p = zonedParts(c.date, zone);
    const key = `${p.y}-${String(p.m).padStart(2, '0')}`;
    const b = buckets.get(key) || { key, counted: 0, attended: 0 };
    b.counted += 1;
    if (ATTENDED.includes(c.status)) b.attended += 1;
    buckets.set(key, b);
  }
  return [...buckets.values()]
    .sort((a, b) => (a.key < b.key ? -1 : 1))
    .map(b => ({ ...b, pct: round1((100 * b.attended) / b.counted) }));
}

// Rolling attendance rate over the last `window` counted classes, one point per class, oldest first.
export function rollingRate(perClass, window = 4) {
  const counted = [...perClass]
    .filter(c => c.status && c.status !== 'excused')
    .sort((a, b) => a.date - b.date);
  return counted.map((c, i) => {
    const slice = counted.slice(Math.max(0, i - window + 1), i + 1);
    const ok = slice.filter(x => ATTENDED.includes(x.status)).length;
    return { date: c.date, pct: round1((100 * ok) / slice.length), n: slice.length };
  });
}

export function trendWord(points) {
  if (points.length < 4) return { tone: 'info', word: 'Not enough classes yet to show a trend' };
  const half = Math.floor(points.length / 2);
  const avg = a => a.reduce((s, p) => s + p.pct, 0) / a.length;
  const diff = avg(points.slice(-half)) - avg(points.slice(0, half));
  if (diff >= 5) return { tone: 'covered', word: 'Improving' };
  if (diff <= -5) return { tone: 'waiting', word: 'Slipping' };
  return { tone: 'info', word: 'Steady' };
}

export function lateSummary(perClass) {
  const late = perClass
    .filter(c => c.lateMin !== null && c.lateMin !== undefined && ATTENDED.includes(c.status))
    .map(c => c.lateMin);
  if (!late.length) return { n: 0, average: null, worst: null, onTimeShare: null };
  return {
    n: late.length,
    average: round1(late.reduce((a, b) => a + b, 0) / late.length),
    worst: Math.max(...late),
    onTimeShare: round1((100 * late.filter(m => m <= 5).length) / late.length),
  };
}

export const heatLevel = status => clamp(RANK[status] || 0, 0, 5);
export { DAY };
