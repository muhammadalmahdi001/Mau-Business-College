const LAB_NAMES = {
  IPLAB: "Networking",
  ICTL: "ICT Systems",
  SDLAB: "Software Development",
  CYBLAB: "Cybersecurity",
  AILAB: "AI & Data Science",
  STATLAB: "Statistics",
  INSLAB: "Insurance",
  BNKLAB: "Banking",
  FSSLAB: "Finance & Sales",
  PADLAB: "Public Administration",
  OFFLAB: "Office Administration",
  RMLAB: "Records Management",
  EVLAB: "Evidence & Portfolio",
  SIMCORE: "Simulation Core",
  GDLAB: "Graphic Design",
  ATTLAB: "Industrial Attachment",
  AUTLAB: "Automation",
  PTLLAB: "Portal",
};
export const labName = (lab) => LAB_NAMES[lab] || lab;
export const labShort = (lab) => String(lab).replace(/LAB$/, "");
export const LAB_COLOURS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
  "var(--chart-6)",
  "var(--chart-7)",
  "var(--chart-8)",
];
export const labColour = (lab) => {
  let n = 0;
  for (const c of String(lab)) n = (n * 31 + c.charCodeAt(0)) >>> 0;
  return LAB_COLOURS[n % LAB_COLOURS.length];
};

export const num = (n, digits = 0) =>
  Number.isFinite(+n)
    ? (+n).toLocaleString("en-KE", { maximumFractionDigits: digits, minimumFractionDigits: 0 })
    : "–";
export const pct = (n, digits = 0) => (Number.isFinite(+n) ? `${(+n).toFixed(digits)}%` : "–");
export const plural = (n, word, many) => `${num(n)} ${n === 1 ? word : many || `${word}s`}`;
export const truncate = (s, n = 80) =>
  String(s).length > n ? `${String(s).slice(0, n - 1)}…` : String(s);
export const titleCase = (s) =>
  String(s)
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
export const initials = (name) =>
  String(name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("") || "?";

export function bytes(n) {
  const units = ["B", "KB", "MB", "GB"];
  let v = Number(n) || 0;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v < 10 && i ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}

export function duration(ms) {
  const s = Math.round(ms / 1000);
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

export function clock(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  const p = (x) => String(x).padStart(2, "0");
  return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${p(mm)}:${p(ss)}`;
}

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayName = (i) => DAY_NAMES[((i % 7) + 7) % 7];

/** '2026-11-11' → '11 Nov 2026' (no timezone surprises: parsed as a plain calendar date). */
export function dateOnly(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(day));
  return m ? `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}` : String(day || "");
}

export function dateTime(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function timeOnly(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function relTime(iso, now = Date.now()) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const diff = Math.round((now - t) / 1000);
  const abs = Math.abs(diff);
  const fut = diff < 0;
  const wrap = (n, u) =>
    fut ? `in ${n} ${u}${n === 1 ? "" : "s"}` : `${n} ${u}${n === 1 ? "" : "s"} ago`;
  if (abs < 45) return fut ? "in a moment" : "just now";
  if (abs < 3600) return wrap(Math.round(abs / 60), "minute");
  if (abs < 86400) return wrap(Math.round(abs / 3600), "hour");
  if (abs < 86400 * 30) return wrap(Math.round(abs / 86400), "day");
  if (abs < 86400 * 365) return wrap(Math.round(abs / (86400 * 30)), "month");
  return wrap(Math.round(abs / (86400 * 365)), "year");
}

export function greeting(hour = new Date().getHours()) {
  return hour < 5
    ? "Working late"
    : hour < 12
      ? "Good morning"
      : hour < 17
        ? "Good afternoon"
        : "Good evening";
}

/** Local YYYY-MM-DD for a Date (not UTC). */
export function localDay(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function addDay(day, n) {
  const [y, m, d] = day.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

export function mondayOf(day) {
  const [y, m, d] = day.split("-").map(Number);
  const dow = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
  return addDay(day, -dow);
}

export const ordinal = (n) => {
  const v = n % 100;
  return `${n}${["th", "st", "nd", "rd"][(v - 20) % 10] || ["th", "st", "nd", "rd"][v] || "th"}`;
};
