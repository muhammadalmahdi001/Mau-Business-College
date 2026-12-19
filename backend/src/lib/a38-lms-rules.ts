// A38 LMS — pure rules for platform foundation features (no db, no express; `now` is passed in).
export const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/;
export function parseSemver(v: string): [number, number, number] | null {
  const m = SEMVER.exec(v.trim().replace(/^[\^~>=<\s]+/, ""));
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
/** LMS029: how far behind a dependency is. */
export function versionGap(
  current: string,
  latest: string | null | undefined,
): "current" | "patch" | "minor" | "major" | "unknown" {
  const c = parseSemver(current),
    l = latest ? parseSemver(latest) : null;
  if (!c || !l) return "unknown";
  if (l[0] > c[0]) return "major";
  if (l[0] === c[0] && l[1] > c[1]) return "minor";
  if (l[0] === c[0] && l[1] === c[1] && l[2] > c[2]) return "patch";
  return "current";
}
/** LMS030: what changed between two setting values (secrets are never shown). */
const SECRET = /(secret|token|password|key|credential)/i;
export const redact = (key: string, v: unknown) =>
  SECRET.test(key) && v !== null && v !== undefined ? "[hidden]" : v;
export function describeChange(key: string, before: unknown, after: unknown): string {
  const b = JSON.stringify(redact(key, before) ?? null),
    a = JSON.stringify(redact(key, after) ?? null);
  return before === undefined || before === null
    ? `${key} set to ${a}`
    : after === undefined || after === null
      ? `${key} cleared (was ${b})`
      : `${key}: ${b} → ${a}`;
}
export const changed = (before: unknown, after: unknown) =>
  JSON.stringify(before ?? null) !== JSON.stringify(after ?? null);
/** LMS026: stable bucket 0-99 for a (flag, user) pair so a rollout never flickers. */
export function bucketOf(key: string, userId: string): number {
  let h = 2166136261;
  for (const ch of `${key}:${userId}`) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h % 100;
}
export type Flag = { enabled: boolean; percent: number; roles: string[]; userIds: string[] };
export function flagDecision(
  f: Flag | null | undefined,
  key: string,
  user: { id: string; role: string } | null,
): boolean {
  if (!f || !f.enabled) return false;
  if (user && f.userIds.includes(user.id)) return true;
  if (user && f.roles.includes(user.role)) return true;
  if (f.percent >= 100) return true;
  if (f.percent <= 0 || !user) return false;
  return bucketOf(key, user.id) < f.percent;
}
export const flagProblem = (key: string, percent: number) =>
  !/^[a-z][a-z0-9._-]{2,59}$/.test(key)
    ? "Flag keys are 3-60 characters: lowercase letters, digits, dots, dashes."
    : !Number.isInteger(percent) || percent < 0 || percent > 100
      ? "Rollout percent is a whole number from 0 to 100."
      : null;
/** LMS039: is the platform closed to this caller right now? */
export type Window = {
  startsAt: Date;
  endsAt: Date;
  active: boolean;
  message: string;
  allowRoles: string[];
};
export function maintenanceDecision(
  w: Window | null,
  now: Date,
  user: { role: string } | null,
  path: string,
): { blocked: boolean; retryAfterSeconds: number; message: string } {
  const open = { blocked: false, retryAfterSeconds: 0, message: "" };
  if (!w || !w.active || now < w.startsAt || now >= w.endsAt) return open;
  if (/^\/api\/(health|auth\/login|auth\/me|lms-config\/public)/.test(path)) return open;
  if (
    user &&
    (["SUPER_ADMIN", "ICT_ADMIN"].includes(user.role) || w.allowRoles.includes(user.role))
  )
    return open;
  return {
    blocked: true,
    retryAfterSeconds: Math.max(1, Math.ceil((w.endsAt.getTime() - now.getTime()) / 1000)),
    message: w.message,
  };
}
export const windowProblem = (s: Date, e: Date, msg: string) =>
  e <= s
    ? "The window must end after it starts."
    : e.getTime() - s.getTime() > 72 * 3_600_000
      ? "Maintenance longer than 72 hours needs the principal's decision, not a schedule."
      : msg.trim().length < 5
        ? "Write a message learners will see."
        : null;
/** LMS036: wall-clock parts of an instant in an IANA zone. */
export function zonedParts(d: Date, timeZone: string) {
  const f = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
  });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour),
    minute: Number(p.minute),
    weekday: String(p.weekday),
  };
}
export const validZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
export function offsetMinutes(d: Date, timeZone: string) {
  const p = zonedParts(d, timeZone);
  return Math.round(
    (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) -
      Math.floor(d.getTime() / 60000) * 60000) /
      60000,
  );
}
/** The UTC instant at which a wall-clock time occurs in a zone (what "schedule for 14:00 local" means). */
export function utcFromLocal(
  y: number,
  mo: number,
  d: number,
  h: number,
  mi: number,
  timeZone: string,
): Date {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off = offsetMinutes(new Date(guess), timeZone);
  const t = new Date(guess - off * 60000);
  const off2 = offsetMinutes(t, timeZone);
  return off2 === off ? t : new Date(guess - off2 * 60000);
}
export const inHours = (d: Date, tz: string, from: number, to: number) => {
  const h = zonedParts(d, tz).hour;
  return from <= to ? h >= from && h < to : h >= from || h < to;
};
/** LMS037: number, currency and date formatting from a locale config. */
export type Fmt = {
  dateFormat: string;
  timeFormat: string;
  currency: string;
  currencyDisplay: string;
  decimalSeparator: string;
  thousandSeparator: string;
};
export const DATE_FORMATS = ["dd/MM/yyyy", "MM/dd/yyyy", "yyyy-MM-dd", "d MMM yyyy", "dd.MM.yyyy"];
export function formatNumber(
  n: number,
  f: Pick<Fmt, "decimalSeparator" | "thousandSeparator">,
  decimals = 0,
): string {
  if (!Number.isFinite(n)) return "";
  const neg = n < 0;
  const [i, d = ""] = Math.abs(n).toFixed(decimals).split(".");
  const g = i.replace(/\B(?=(\d{3})+(?!\d))/g, f.thousandSeparator);
  return (neg ? "-" : "") + g + (decimals ? f.decimalSeparator + d : "");
}
export const formatMoney = (n: number, f: Fmt) => {
  const sym =
    f.currencyDisplay === "code"
      ? f.currency + " "
      : f.currency === "KES"
        ? "KES "
        : f.currency === "USD"
          ? "$"
          : f.currency + " ";
  return sym + formatNumber(n, f, 2);
};
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function formatDate(d: Date, f: Fmt, tz: string, withTime = false): string {
  const p = zonedParts(d, tz),
    two = (x: number) => String(x).padStart(2, "0");
  const date = f.dateFormat
    .replace("yyyy", String(p.year))
    .replace("MMM", MON[p.month - 1])
    .replace("MM", two(p.month))
    .replace("dd", two(p.day))
    .replace(/\bd\b/, String(p.day));
  if (!withTime) return date;
  const h12 = f.timeFormat === "12h";
  const hh = h12 ? p.hour % 12 || 12 : p.hour;
  return `${date} ${h12 ? hh : two(hh)}:${two(p.minute)}${h12 ? (p.hour < 12 ? " am" : " pm") : ""}`;
}
export const localeProblem = (c: {
  code: string;
  currency: string;
  dateFormat: string;
  decimalSeparator: string;
  thousandSeparator: string;
  timeFormat: string;
}) =>
  !/^[a-z]{2,3}(-[A-Z]{2})?$/.test(c.code)
    ? "Language codes look like en, sw or en-KE."
    : !/^[A-Z]{3}$/.test(c.currency)
      ? "Currency is a three-letter code such as KES."
      : !DATE_FORMATS.includes(c.dateFormat)
        ? `Date format must be one of ${DATE_FORMATS.join(", ")}.`
        : !["12h", "24h"].includes(c.timeFormat)
          ? "Time format is 12h or 24h."
          : c.decimalSeparator === c.thousandSeparator
            ? "Decimal and thousand separators must differ."
            : null;
/** LMS038: replace {term:key} tokens and look up labels with fallback to the default wording. */
export function termLabel(
  map: Record<string, { label: string; plural?: string | null }>,
  key: string,
  fallback: string,
  plural = false,
) {
  const t = map[key];
  return t ? (plural && t.plural ? t.plural : t.label) : fallback;
}
export const applyTerms = (
  text: string,
  map: Record<string, { label: string; plural?: string | null }>,
) =>
  text.replace(/\{term:([a-z_]+)(\|plural)?\}/g, (_m, k: string, p?: string) =>
    termLabel(map, k, k.replace(/_/g, " "), !!p),
  );
export const TERM_KEYS = [
  "programme",
  "unit",
  "course",
  "lesson",
  "term",
  "trainer",
  "student",
  "assessment",
  "cohort",
  "campus",
  "department",
];
/** LMS032: safe list parameters. Sorting is only allowed on listed fields. */
export function listQuery(
  q: Record<string, string | undefined>,
  opts: { sortable: string[]; defaultSort: string; maxPage: number; defaultPage: number },
) {
  const size = Math.min(
      opts.maxPage,
      Math.max(1, Number(q.size ?? opts.defaultPage) || opts.defaultPage),
    ),
    page = Math.max(1, Number(q.page ?? 1) || 1);
  const raw = q.sort ?? opts.defaultSort,
    desc = raw.startsWith("-"),
    field = raw.replace(/^[-+]/, ""),
    sortField = opts.sortable.includes(field) ? field : opts.defaultSort.replace(/^[-+]/, "");
  return {
    page,
    size,
    skip: (page - 1) * size,
    sortField,
    direction: (q.sort ? desc : opts.defaultSort.startsWith("-"))
      ? ("desc" as const)
      : ("asc" as const),
    search: (q.q ?? "").trim().slice(0, 100),
  };
}
/** LMS022: latency percentile from a histogram of fixed buckets. */
export const BUCKETS = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000];
export const bucketIndex = (ms: number) => {
  const i = BUCKETS.findIndex((b) => ms <= b);
  return i < 0 ? BUCKETS.length : i;
};
export function percentile(hist: number[], p: number): number {
  const total = hist.reduce((a, b) => a + b, 0);
  if (!total) return 0;
  let acc = 0;
  for (let i = 0; i < hist.length; i++) {
    acc += hist[i];
    if (acc / total >= p) return BUCKETS[Math.min(i, BUCKETS.length - 1)];
  }
  return BUCKETS[BUCKETS.length - 1];
}
export const routeKey = (method: string, path: string) =>
  `${method} ${path
    .split("?")[0]
    .replace(/[0-9a-f]{8}-[0-9a-f-]{27,}|c[a-z0-9]{24}|\b\d+\b/g, ":id")
    .slice(0, 120)}`;
export const slow = (avgMs: number, p95: number, budget = 800) =>
  p95 > budget || avgMs > budget / 2;
/** LMS016: cache entry freshness. */
export const fresh = (storedAt: number, ttlMs: number, now: number) => now - storedAt < ttlMs;
export const hitRate = (hits: number, misses: number) =>
  hits + misses ? Math.round((hits / (hits + misses)) * 100) : 0;
/** LMS024 / LMS025: backup health against the recovery point objective, and DR plan completeness. */
export function backupHealth(
  runs: { status: string; finishedAt: Date | null; startedAt: Date }[],
  rpoMinutes: number,
  now: Date,
) {
  const ok = runs
    .filter((r) => r.status === "success" && r.finishedAt)
    .sort((a, b) => b.finishedAt!.getTime() - a.finishedAt!.getTime())[0];
  const ageMin = ok ? Math.round((now.getTime() - ok.finishedAt!.getTime()) / 60000) : null;
  return {
    lastSuccessAt: ok?.finishedAt ?? null,
    ageMinutes: ageMin,
    withinRpo: ageMin !== null && ageMin <= rpoMinutes,
    failedLast7d: runs.filter(
      (r) => r.status !== "success" && now.getTime() - r.startedAt.getTime() < 7 * 86_400_000,
    ).length,
  };
}
export const DR_STEPS_REQUIRED = [
  "declare",
  "assess",
  "restore_database",
  "restore_files",
  "verify",
  "switch_traffic",
  "notify",
  "review",
];
export function drPlanProblems(p: {
  rtoMinutes: number;
  rpoMinutes: number;
  steps: { key: string; owner: string; instruction: string }[];
}): string[] {
  const out: string[] = [];
  if (p.rtoMinutes <= 0 || p.rpoMinutes < 0)
    out.push("RTO must be above zero and RPO cannot be negative.");
  const keys = p.steps.map((s) => s.key);
  for (const k of DR_STEPS_REQUIRED) if (!keys.includes(k)) out.push(`Missing step: ${k}.`);
  if (new Set(keys).size !== keys.length) out.push("Step keys must be unique.");
  for (const s of p.steps)
    if (s.owner.trim().length < 2 || s.instruction.trim().length < 10)
      out.push(`Step ${s.key} needs an owner and a written instruction.`);
  return out;
}
export const restoreTestOverdue = (lastPassedAt: Date | null, now: Date, everyDays = 180) =>
  !lastPassedAt || now.getTime() - lastPassedAt.getTime() > everyDays * 86_400_000;
/** LMS013: API versions. */
export const apiVersionOf = (path: string): { version: string | null; rest: string } => {
  const m = /^\/api\/(v\d+)(\/.*)?$/.exec(path);
  return m ? { version: m[1], rest: "/api" + (m[2] ?? "") } : { version: null, rest: path };
};
export const sunsetHeader = (sunsetAt: Date | null) => (sunsetAt ? sunsetAt.toUTCString() : null);
/** LMS027: policy keys with their allowed ranges. */
export const POLICY_SPEC: Record<
  string,
  {
    type: "int" | "bool" | "pct";
    min?: number;
    max?: number;
    default: number | boolean;
    label: string;
  }
> = {
  "quiz.maxAttempts": {
    type: "int",
    min: 1,
    max: 10,
    default: 1,
    label: "Attempts allowed per quiz",
  },
  "pass.markPercent": { type: "pct", default: 40, label: "Default pass mark (%)" },
  "late.penaltyPercent": { type: "pct", default: 10, label: "Late submission penalty (%)" },
  "attendance.minPercent": { type: "pct", default: 75, label: "Minimum attendance (%)" },
  "reading.progressive": { type: "bool", default: true, label: "Notes must be read in order" },
  "assessment.reassessMaxAttempts": {
    type: "int",
    min: 1,
    max: 5,
    default: 3,
    label: "Reassessment attempts per competency",
  },
  "grade.appealDays": {
    type: "int",
    min: 1,
    max: 60,
    default: 14,
    label: "Days to appeal a grade",
  },
  "appeal.retentionYears": {
    type: "int",
    min: 1,
    max: 25,
    default: 6,
    label: "Years to keep decided appeals",
  }, // A40 APL007 / APL019
  "list.defaultPageSize": {
    type: "int",
    min: 5,
    max: 100,
    default: 25,
    label: "Rows per page by default",
  },
  "list.maxPageSize": {
    type: "int",
    min: 10,
    max: 500,
    default: 100,
    label: "Largest page a user may ask for",
  },
};
export function policyProblem(key: string, value: unknown): string | null {
  const s = POLICY_SPEC[key];
  if (!s) return `Unknown policy ${key}.`;
  if (s.type === "bool") return typeof value === "boolean" ? null : "That policy is on or off.";
  if (typeof value !== "number" || !Number.isInteger(value)) return "Use a whole number.";
  const lo = s.type === "pct" ? 0 : (s.min ?? 0),
    hi = s.type === "pct" ? 100 : (s.max ?? 1000);
  return value < lo || value > hi ? `Allowed range is ${lo} to ${hi}.` : null;
}
export const policyValue = (rows: Record<string, unknown>, key: string) =>
  key in rows && policyProblem(key, rows[key]) === null ? rows[key] : POLICY_SPEC[key]?.default;
/** LMS005: which term a date falls in, with a continuous 8-week cycle from an anchor. */
export function termContext(anchor: Date, now: Date, weeks = 8) {
  const days = Math.floor((now.getTime() - anchor.getTime()) / 86_400_000);
  if (days < 0)
    return {
      termNumber: 0,
      weekOfTerm: 0,
      startsOn: anchor,
      endsOn: new Date(anchor.getTime() + weeks * 7 * 86_400_000 - 86_400_000),
      academicYear: String(anchor.getUTCFullYear()),
      upcoming: true,
    };
  const idx = Math.floor(days / (weeks * 7)),
    start = new Date(anchor.getTime() + idx * weeks * 7 * 86_400_000),
    end = new Date(start.getTime() + weeks * 7 * 86_400_000 - 86_400_000),
    termsPerYear = Math.floor(52 / weeks);
  const yearIdx = Math.floor(idx / termsPerYear);
  return {
    termNumber: (idx % termsPerYear) + 1,
    weekOfTerm: Math.floor((days % (weeks * 7)) / 7) + 1,
    startsOn: start,
    endsOn: end,
    academicYear: `${anchor.getUTCFullYear() + yearIdx}/${String((anchor.getUTCFullYear() + yearIdx + 1) % 100).padStart(2, "0")}`,
    upcoming: false,
  };
}
/** LMS007: course → module → lesson → block hierarchy checks. */
export function hierarchyProblems(
  modules: {
    id: string;
    title: string;
    order: number;
    lessons: { id: string; title: string; order: number; blocks: number }[];
  }[],
): string[] {
  const out: string[] = [],
    seen = new Set<number>();
  for (const m of modules) {
    if (seen.has(m.order)) out.push(`Two modules share position ${m.order}.`);
    seen.add(m.order);
    if (!m.lessons.length) out.push(`Module "${m.title}" has no lessons.`);
    const ls = new Set<number>();
    for (const l of m.lessons) {
      if (ls.has(l.order)) out.push(`Module "${m.title}": two lessons share position ${l.order}.`);
      ls.add(l.order);
      if (l.blocks === 0) out.push(`Lesson "${l.title}" has no topics (content blocks).`);
    }
  }
  return out;
}
/** LMS004 */
export const campusProblem = (code: string, name: string, tz: string) =>
  !/^[A-Z0-9]{2,8}$/.test(code)
    ? "Campus codes are 2-8 capitals or digits."
    : name.trim().length < 3
      ? "Give the campus a name."
      : !validZone(tz)
        ? "Unknown time zone."
        : null;
export const MEMBER_KINDS = ["student", "staff", "head"];

/** LMS035: pick the best active language for an Accept-Language header. */
export function negotiateLocale(
  header: string | undefined,
  active: string[],
  fallback: string,
): string {
  const wanted = (header ?? "")
    .split(",")
    .map((p) => {
      const [tag, q] = p.trim().split(";q=");
      return { tag: tag.toLowerCase(), q: q ? Number(q) : 1 };
    })
    .filter((x) => x.tag && Number.isFinite(x.q))
    .sort((a, b) => b.q - a.q);
  for (const w of wanted) {
    const exact = active.find((a) => a.toLowerCase() === w.tag);
    if (exact) return exact;
    const base = active.find((a) => a.toLowerCase() === w.tag.split("-")[0]);
    if (base) return base;
  }
  return fallback;
}
/** LMS029: parse dependency maps from a package.json body. */
export function readDependencies(pkg: {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}) {
  const out: { name: string; kind: string; current: string }[] = [];
  for (const [name, v] of Object.entries(pkg.dependencies ?? {}))
    out.push({ name, kind: "runtime", current: v.replace(/^[\^~]/, "") });
  for (const [name, v] of Object.entries(pkg.devDependencies ?? {}))
    out.push({ name, kind: "dev", current: v.replace(/^[\^~]/, "") });
  return out;
}
export const POLICIES = ["allow", "pin", "block"];
