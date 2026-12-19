// Time helpers that work in a named zone (the college's), so a phone set to another zone, a test run on a
// server and a laptop all agree about which day a class falls on. No DOM, no imports.

export const MIN = 60000;
export const HOUR = 3600000;
export const DAY = 86400000;
export const DEFAULT_ZONE = 'Africa/Nairobi';
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const formatters = new Map();
function formatter(zone) {
  if (!formatters.has(zone)) {
    formatters.set(
      zone,
      new Intl.DateTimeFormat('en-GB', {
        timeZone: zone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        weekday: 'short',
      }),
    );
  }
  return formatters.get(zone);
}

export function zonedParts(ts, zone = DEFAULT_ZONE) {
  const o = {};
  for (const p of formatter(zone).formatToParts(new Date(ts))) o[p.type] = p.value;
  return {
    y: +o.year,
    m: +o.month,
    d: +o.day,
    hh: +o.hour % 24,
    mm: +o.minute,
    ss: +o.second,
    wd: WEEKDAYS.indexOf(o.weekday),
  };
}

export function zoneOffsetMin(ts, zone = DEFAULT_ZONE) {
  const p = zonedParts(ts, zone);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm, p.ss);
  return Math.round((asUtc - Math.floor(ts / 1000) * 1000) / MIN);
}

// The instant at which the wall clock in `zone` reads y-m-d hh:mm. Two passes so a daylight-saving jump is honoured.
export function zonedTime({ y, m, d, hh = 0, mm = 0 }, zone = DEFAULT_ZONE) {
  const naive = Date.UTC(y, m - 1, d, hh, mm);
  const first = naive - zoneOffsetMin(naive, zone) * MIN;
  return naive - zoneOffsetMin(first, zone) * MIN;
}

export const startOfDay = (ts, zone = DEFAULT_ZONE) => {
  const p = zonedParts(ts, zone);
  return zonedTime({ y: p.y, m: p.m, d: p.d }, zone);
};

export function addDays(ts, n, zone = DEFAULT_ZONE) {
  const p = zonedParts(ts, zone);
  return zonedTime({ y: p.y, m: p.m, d: p.d + n, hh: p.hh, mm: p.mm }, zone);
}

const two = n => String(n).padStart(2, '0');

export function dayKey(ts, zone = DEFAULT_ZONE) {
  const p = zonedParts(ts, zone);
  return `${p.y}-${two(p.m)}-${two(p.d)}`;
}

export const sameDay = (a, b, zone = DEFAULT_ZONE) => dayKey(a, zone) === dayKey(b, zone);

export function weekStart(ts, zone = DEFAULT_ZONE, startsOn = 1) {
  const p = zonedParts(ts, zone);
  const back = (p.wd - startsOn + 7) % 7;
  return addDays(startOfDay(ts, zone), -back, zone);
}

export const minutesOfDay = (ts, zone = DEFAULT_ZONE) => {
  const p = zonedParts(ts, zone);
  return p.hh * 60 + p.mm;
};

export const fmtClock = (ts, zone = DEFAULT_ZONE) => {
  const p = zonedParts(ts, zone);
  return `${two(p.hh)}:${two(p.mm)}`;
};

export function fmtDayLabel(ts, zone = DEFAULT_ZONE, locale = 'en-GB') {
  return new Intl.DateTimeFormat(locale, {
    timeZone: zone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(new Date(ts));
}

export function fmtMonthLabel(ts, zone = DEFAULT_ZONE, locale = 'en-GB') {
  return new Intl.DateTimeFormat(locale, { timeZone: zone, month: 'long', year: 'numeric' }).format(
    new Date(ts),
  );
}

// "in 12 min", "in 2 h 5 min", "in 3 days". Past values read "started 4 min ago".
export function countdownText(ms) {
  const abs = Math.abs(ms);
  const min = Math.round(abs / MIN);
  let body;
  if (abs < MIN) body = 'under a minute';
  else if (min < 60) body = `${min} min`;
  else if (abs < DAY) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    body = m ? `${h} h ${m} min` : `${h} h`;
  } else {
    const d = Math.round(abs / DAY);
    body = `${d} ${d === 1 ? 'day' : 'days'}`;
  }
  if (abs < MIN) return ms >= 0 ? 'in under a minute' : 'just now';
  return ms >= 0 ? `in ${body}` : `${body} ago`;
}

// 3725 -> "1:02:05", 65 -> "1:05"
export function fmtStamp(totalSec) {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}

// Parses "1:05" or "1:02:05" back to seconds; returns null when it is not a time.
export function parseStamp(text) {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(String(text).trim());
  if (!m) return null;
  const h = m[1] ? +m[1] : 0;
  if (+m[3] > 59 || +m[2] > 59) return null;
  return h * 3600 + +m[2] * 60 + +m[3];
}

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const round1 = n => Math.round(n * 10) / 10;
