import { t } from './i18n.js';
// Formatting helpers. Numbers use tabular figures; dates are written the way a learner would say them.
const MIN = 60000,
  HOUR = 3600000,
  DAY = 86400000;
export { MIN, HOUR, DAY };

const dateOpts = { day: 'numeric', month: 'short' };
const timeOpts = { hour: '2-digit', minute: '2-digit', hour12: false };

export const two = n => String(n).padStart(2, '0');

export function fmtTime(ts) {
  return ts ? new Date(ts).toLocaleTimeString('en-GB', timeOpts) : '—';
}
export function fmtDate(ts) {
  return ts ? new Date(ts).toLocaleDateString('en-GB', { ...dateOpts, year: 'numeric' }) : '—';
}
export function fmtShortDate(ts) {
  return ts ? new Date(ts).toLocaleDateString('en-GB', dateOpts) : '—';
}
export function fmtDateTime(ts) {
  return ts ? `${fmtShortDate(ts)}, ${fmtTime(ts)}` : '—';
}
export function fmtWeekday(ts) {
  return ts ? new Date(ts).toLocaleDateString('en-GB', { weekday: 'long' }) : '—';
}

export function fmtRange(start, durationMin) {
  if (!start) return '—';
  const end = start + durationMin * MIN;
  return `${fmtTime(start)}–${fmtTime(end)}`;
}

export function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}
export function startOfDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
export function startOfWeek(ts) {
  const d = new Date(startOfDay(ts));
  const wd = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - wd);
  return d.getTime();
}
export function isToday(ts) {
  return dayKey(ts) === dayKey(Date.now());
}

// "in 12 minutes", "3 hours ago", "yesterday".
export function relative(ts, now = Date.now()) {
  if (!ts) return '—';
  const diff = ts - now,
    abs = Math.abs(diff);
  const unit = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  let text;
  if (abs < MIN) return diff >= 0 ? 'in a moment' : 'just now';
  if (abs < HOUR) text = unit(Math.round(abs / MIN), 'minute');
  else if (abs < DAY) text = unit(Math.round(abs / HOUR), 'hour');
  else if (abs < 2 * DAY) return diff >= 0 ? 'tomorrow' : 'yesterday';
  else text = unit(Math.round(abs / DAY), 'day');
  return diff >= 0 ? `in ${text}` : `${text} ago`;
}

export function fmtDuration(ms) {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return '—';
  const s = Math.max(0, Math.round(ms / 1000));
  const hh = Math.floor(s / 3600),
    mm = Math.floor((s % 3600) / 60),
    ss = s % 60;
  if (hh) return `${hh}:${two(mm)}:${two(ss)}`;
  return `${mm}:${two(ss)}`;
}

export function fmtMinutes(min) {
  if (min === null || min === undefined) return '—';
  if (min < 60) return `${Math.round(min)} min`;
  const h = Math.floor(min / 60),
    m = Math.round(min % 60);
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function fmtBytes(n) {
  if (n === null || n === undefined) return '—';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0,
    v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

export const fmtPct = (v, d = 0) =>
  v === null || v === undefined || Number.isNaN(v) ? '—' : `${Number(v).toFixed(d)}%`;
export const fmtNum = v => (v === null || v === undefined ? '—' : Number(v).toLocaleString('en-GB'));
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const initials = name =>
  String(name || '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0].toUpperCase())
    .join('');
export const titleCase = s =>
  String(s || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
export const sentence = s => {
  const t = String(s || '')
    .replace(/[_-]+/g, ' ')
    .trim();
  return t ? t[0].toUpperCase() + t.slice(1) : '';
};
export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// <input type="datetime-local"> wants local time without a zone.
export function toLocalInput(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
}
export const fromLocalInput = v => (v ? new Date(v).getTime() : null);

export function greeting(now = new Date()) {
  const h = now.getHours();
  return h < 12 ? t('greeting.morning') : h < 17 ? t('greeting.afternoon') : t('greeting.evening');
}

// Status vocabulary shared by every screen: word, chip tone, icon.
export const STATUS = {
  present: { word: 'Present', tone: 'covered', icon: 'check' },
  late: { word: 'Late', tone: 'waiting', icon: 'clock' },
  left_early: { word: 'Left early', tone: 'waiting', icon: 'clock' },
  absent: { word: 'Absent', tone: 'problem', icon: 'alert' },
  excused: { word: 'Excused', tone: 'info', icon: 'info' },
  pending: { word: 'Waiting for review', tone: 'waiting', icon: 'clock' },
  needs_review: { word: 'Needs review', tone: 'waiting', icon: 'clock' },
  scheduled: { word: 'Scheduled', tone: 'info', icon: 'calendar' },
  open: { word: 'Open to join', tone: 'covered', icon: 'check' },
  live: { word: 'Live now', tone: 'live', icon: 'record' },
  paused: { word: 'Paused', tone: 'waiting', icon: 'pause' },
  ended: { word: 'Ended', tone: 'neutral', icon: 'check' },
  cancelled: { word: 'Cancelled', tone: 'problem', icon: 'x' },
  draft: { word: 'Draft', tone: 'neutral', icon: 'pencil' },
  closed: { word: 'Closed', tone: 'neutral', icon: 'lock' },
  complete: { word: 'Ready', tone: 'covered', icon: 'check' },
  recording: { word: 'Recording', tone: 'live', icon: 'record' },
  failed: { word: 'Failed', tone: 'problem', icon: 'alert' },
  fulfilled: { word: 'Done', tone: 'covered', icon: 'check' },
  rejected: { word: 'Not approved', tone: 'problem', icon: 'x' },
  approved: { word: 'Approved', tone: 'covered', icon: 'check' },
  active: { word: 'In the room', tone: 'covered', icon: 'check' },
  waiting: { word: 'Waiting room', tone: 'waiting', icon: 'clock' },
  suspended: { word: 'Suspended', tone: 'problem', icon: 'alert' },
  provisional: { word: 'Provisional', tone: 'info', icon: 'info' },
  missing: { word: 'Missing', tone: 'problem', icon: 'alert' },
};

export function statusOf(key) {
  return STATUS[key] || { word: sentence(key), tone: 'neutral', icon: 'info' };
}
