/** Locale-aware formatting. All dates are shown in Nairobi time unless a time zone is passed. */
export const DEFAULT_TZ = "Africa/Nairobi";
type D = Date | string | number;
const toDate = (d: D): Date => (d instanceof Date ? d : new Date(d));
const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(locale: string, tz: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = locale + tz + JSON.stringify(opts);
  let f = fmtCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, { timeZone: tz, ...opts });
    fmtCache.set(key, f);
  }
  return f;
}
/** "8 Nov 2026" */
export function formatDate(d: D, locale = "en-GB", tz = DEFAULT_TZ): string {
  return fmt(locale, tz, { day: "numeric", month: "short", year: "numeric" }).format(toDate(d));
}
/** "28 Nov" (no year) */
export function formatDayMonth(d: D, locale = "en-GB", tz = DEFAULT_TZ): string {
  return fmt(locale, tz, { day: "numeric", month: "short" }).format(toDate(d));
}
/** "8 Nov 2026, 06:22" */
export function formatDateTime(d: D, locale = "en-GB", tz = DEFAULT_TZ): string {
  return fmt(locale, tz, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(toDate(d));
}
export function formatTime(d: D, locale = "en-GB", tz = DEFAULT_TZ): string {
  return fmt(locale, tz, { hour: "2-digit", minute: "2-digit", hour12: false }).format(toDate(d));
}
const dayKey = (d: Date, tz: string) =>
  fmt("en-CA", tz, { year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
export interface RelativeWords {
  today: string;
  yesterday: string;
  tomorrow: string;
}
/** "Today", "Yesterday", weekday name within the last 6 days ("Mon"), otherwise "8 Nov 2026". */
export function relativeDay(
  d: D,
  now: D = new Date(),
  words: RelativeWords = { today: "Today", yesterday: "Yesterday", tomorrow: "Tomorrow" },
  locale = "en-GB",
  tz = DEFAULT_TZ,
): string {
  const date = toDate(d);
  const n = toDate(now);
  const a = Date.parse(dayKey(date, tz));
  const b = Date.parse(dayKey(n, tz));
  const diff = Math.round((b - a) / 86_400_000);
  if (diff === 0) return words.today;
  if (diff === 1) return words.yesterday;
  if (diff === -1) return words.tomorrow;
  if (diff > 1 && diff < 7) return fmt(locale, tz, { weekday: "short" }).format(date);
  return formatDate(date, locale, tz);
}
export function formatNumber(
  n: number,
  locale = "en-GB",
  opts: Intl.NumberFormatOptions = {},
): string {
  return new Intl.NumberFormat(locale, opts).format(n);
}
export function formatPercent(n: number, locale = "en-GB"): string {
  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(
    n / 100,
  );
}
export function formatBytes(bytes: number, locale = "en-GB"): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  const units = ["B", "KB", "MB", "GB"];
  let v = bytes;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) {
    v /= 1000;
    i++;
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: v < 10 && i > 0 ? 1 : 0 }).format(v)} ${units[i]}`;
}
/** plural(3, 'criterion', 'criteria') -> "3 criteria" */
export function plural(n: number, one: string, many: string, locale = "en-GB"): string {
  return `${formatNumber(n, locale)} ${n === 1 ? one : many}`;
}
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  return (
    (parts[0][0] ?? "") + (parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : "")
  ).toUpperCase();
}
export function hashIndex(s: string, mod: number): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % mod;
}
