// A44 MOB — pure rules for mobile security, local data protection, offline expiry, offline assessments, device compatibility and privacy-safe analytics.
import { randomBytes } from "node:crypto";

/* ---------- MOB025 security ---------- */
export type IntegrityFlag =
  | "rooted"
  | "jailbroken"
  | "emulator"
  | "debugger"
  | "hooked"
  | "os_outdated"
  | "app_tampered"
  | "screen_overlay";
export const FLAGS: Record<IntegrityFlag, { weight: number; block: boolean }> = {
  rooted: { weight: 50, block: false },
  jailbroken: { weight: 50, block: false },
  emulator: { weight: 30, block: false },
  debugger: { weight: 40, block: false },
  hooked: { weight: 80, block: true },
  os_outdated: { weight: 15, block: false },
  app_tampered: { weight: 100, block: true },
  screen_overlay: { weight: 20, block: false },
};
export const MIN_OS: Record<string, number> = { android: 8, ios: 14, web: 0 };
export type DeviceVerdict = {
  action: "allow" | "restrict" | "block";
  risk: number;
  reasons: string[];
  limits: { offlineDownloads: boolean; gradedAssessments: boolean; sensitiveData: boolean };
};
export function evaluateDevice(
  d: {
    platform: string;
    flags: string[];
    osMajor?: number;
    trusted: boolean;
    revoked: boolean;
    lastSeenAt: Date;
  },
  now = new Date(),
): DeviceVerdict {
  const reasons: string[] = [];
  if (d.revoked)
    return {
      action: "block",
      risk: 100,
      reasons: ["This device was signed out by you or an administrator."],
      limits: { offlineDownloads: false, gradedAssessments: false, sensitiveData: false },
    };
  let risk = 0;
  let block = false;
  for (const f of d.flags) {
    const x = FLAGS[f as IntegrityFlag];
    if (!x) continue;
    risk += x.weight;
    reasons.push(flagText(f));
    if (x.block) block = true;
  }
  if (
    d.osMajor != null &&
    MIN_OS[d.platform] != null &&
    d.osMajor < MIN_OS[d.platform] &&
    !d.flags.includes("os_outdated")
  ) {
    risk += FLAGS.os_outdated.weight;
    reasons.push(flagText("os_outdated"));
  }
  if (!d.trusted) {
    risk += 15;
    reasons.push("This device has not been marked as trusted.");
  }
  const idleDays = (now.getTime() - d.lastSeenAt.getTime()) / 86_400_000;
  if (idleDays > 90) {
    risk += 10;
    reasons.push("This device has not been used for over 90 days.");
  }
  risk = Math.min(100, risk);
  const action = block || risk >= 80 ? "block" : risk >= 40 ? "restrict" : "allow";
  return {
    action,
    risk,
    reasons,
    limits: {
      offlineDownloads: action === "allow",
      gradedAssessments: action === "allow" && risk < 20,
      sensitiveData: action !== "block" && risk < 40,
    },
  };
}
export const flagText = (f: string) =>
  (
    ({
      rooted: "The phone is rooted.",
      jailbroken: "The phone is jailbroken.",
      emulator: "The app is running in an emulator.",
      debugger: "A debugger is attached.",
      hooked: "Code injection was detected.",
      os_outdated: "The operating system is out of date.",
      app_tampered: "The app has been modified.",
      screen_overlay: "Another app is drawing over this one.",
    }) as Record<string, string>
  )[f] ?? f;
export const LOCK_TIMEOUT = { min: 30, max: 1800, def: 300 };
export const lockTimeoutOk = (s: number) =>
  Number.isInteger(s) && s >= LOCK_TIMEOUT.min && s <= LOCK_TIMEOUT.max;
export const sessionTooOld = (issuedAt: Date, maxDays: number, now = new Date()) =>
  now.getTime() - issuedAt.getTime() > maxDays * 86_400_000;
export const deviceIdOk = (id: string) => /^[A-Za-z0-9._:-]{8,80}$/.test(id);

/* ---------- MOB026 local data ---------- */
export const KDF = {
  algorithm: "PBKDF2-SHA256",
  iterations: 310_000,
  keyBits: 256,
  cipher: "AES-GCM",
  ivBytes: 12,
};
export const newSalt = () => randomBytes(16).toString("base64");
export const saltOk = (s: string) => {
  try {
    return Buffer.from(s, "base64").length === 16;
  } catch {
    return false;
  }
};
/** What must be stored encrypted on the phone, and what must never be stored at all. */
export const LOCAL_DATA_RULES = {
  encrypt: [
    "offline lesson content",
    "downloaded files",
    "drafts",
    "queued sync operations",
    "cached profile",
  ],
  neverStore: [
    "password",
    "full national id number",
    "payment card numbers",
    "refresh tokens in plain text",
  ],
  maxAgeDays: 30,
};
export type WipeState = "none" | "requested" | "confirmed";
export const wipeState = (d: {
  wipeRequestedAt: Date | null;
  wipeConfirmedAt: Date | null;
}): WipeState => (d.wipeConfirmedAt ? "confirmed" : d.wipeRequestedAt ? "requested" : "none");
export const wipeOverdue = (
  requestedAt: Date | null,
  confirmedAt: Date | null,
  now = new Date(),
  hours = 72,
) => !!requestedAt && !confirmedAt && now.getTime() - requestedAt.getTime() > hours * 3_600_000;
export function storedItemProblems(
  items: { name: string; encrypted: boolean; ageDays: number }[],
): string[] {
  const p: string[] = [];
  for (const i of items) {
    if (LOCAL_DATA_RULES.neverStore.some((n) => i.name.toLowerCase().includes(n.split(" ")[0])))
      p.push(`${i.name} must not be stored on the device.`);
    else if (!i.encrypted) p.push(`${i.name} is stored without encryption.`);
    if (i.ageDays > LOCAL_DATA_RULES.maxAgeDays)
      p.push(`${i.name} is older than ${LOCAL_DATA_RULES.maxAgeDays} days.`);
  }
  return p;
}

/* ---------- MOB027 offline expiry ---------- */
export const EXPIRY_DAYS: Record<string, number> = {
  lesson: 30,
  resource: 30,
  quiz: 3,
  assignment: 7,
};
export type ExpiryState = "valid" | "expiring_soon" | "expired";
export function expiryOf(
  kind: string,
  downloadedAt: Date,
  now = new Date(),
  graceHours = 0,
): { state: ExpiryState; expiresAt: Date; hoursLeft: number } {
  const days = EXPIRY_DAYS[kind] ?? 14;
  const expiresAt = new Date(downloadedAt.getTime() + days * 86_400_000 + graceHours * 3_600_000);
  const left = (expiresAt.getTime() - now.getTime()) / 3_600_000;
  return {
    state: left <= 0 ? "expired" : left <= 48 ? "expiring_soon" : "valid",
    expiresAt,
    hoursLeft: Math.round(left),
  };
}
export function packExpiry(
  items: { id: string; kind: string }[],
  downloadedAt: Date,
  now = new Date(),
) {
  const rows = items.map((i) => ({ ...i, ...expiryOf(i.kind, downloadedAt, now) }));
  return {
    items: rows,
    expired: rows.filter((r) => r.state === "expired").map((r) => r.id),
    soon: rows.filter((r) => r.state === "expiring_soon").map((r) => r.id),
    nextExpiry: rows.length ? new Date(Math.min(...rows.map((r) => r.expiresAt.getTime()))) : null,
  };
}
export const mayOpenOffline = (state: ExpiryState, online: boolean) =>
  state !== "expired" || online;
export const enrolmentEndsExpiry = (courseEnded: boolean, enrolled: boolean) =>
  courseEnded || !enrolled;

/* ---------- MOB028 offline assessments ---------- */
export type OfflineAssessment = {
  type: string;
  builderType: string;
  durationMinutes: number | null;
  maxAttempts: number;
  proctored: boolean;
  opensAt: Date | null;
  closesAt: Date | null;
};
export function offlineDecision(
  a: OfflineAssessment,
  now = new Date(),
): { allowed: boolean; reason: string; mode: "none" | "practice" } {
  if (a.proctored)
    return {
      allowed: false,
      reason: "Proctored assessments need a live connection.",
      mode: "none",
    };
  if (a.type === "FINAL_EXAM" || a.type === "CAT")
    return { allowed: false, reason: "Graded exams and CATs must be taken online.", mode: "none" };
  if (a.type === "PRACTICAL")
    return { allowed: false, reason: "Practicals are submitted online.", mode: "none" };
  if (a.closesAt && now > a.closesAt)
    return { allowed: false, reason: "This assessment is closed.", mode: "none" };
  if (a.opensAt && now < a.opensAt)
    return { allowed: false, reason: "This assessment has not opened.", mode: "none" };
  if (a.type === "FORMATIVE_QUIZ")
    return {
      allowed: true,
      reason: "Practice quiz: you can answer offline; answers sync when you reconnect.",
      mode: "practice",
    };
  return { allowed: false, reason: "This assessment type is online only.", mode: "none" };
}
/** An offline answer batch is accepted only if the work fits inside the allowed time. */
export function offlineSubmissionProblems(
  s: { startedAt: Date; finishedAt: Date; receivedAt: Date; durationMinutes: number | null },
  graceMin = 5,
): string[] {
  const p: string[] = [];
  const taken = (s.finishedAt.getTime() - s.startedAt.getTime()) / 60_000;
  if (taken < 0) p.push("The finish time is before the start time.");
  if (s.durationMinutes && taken > s.durationMinutes + graceMin)
    p.push(
      `The attempt took ${Math.round(taken)} minutes but only ${s.durationMinutes} are allowed.`,
    );
  if (s.finishedAt.getTime() > s.receivedAt.getTime() + 120_000)
    p.push("The finish time is in the future.");
  if (s.receivedAt.getTime() - s.finishedAt.getTime() > 72 * 3_600_000)
    p.push("Answers must be synced within 72 hours.");
  return p;
}
export const offlineAttemptsLeft = (max: number, used: number) => Math.max(0, max - used);

/* ---------- MOB029 compatibility ---------- */
export const MIN_BROWSERS: Record<string, number> = {
  chrome: 90,
  safari: 14,
  firefox: 88,
  edge: 90,
  samsung: 14,
  opera: 76,
};
export const REQUIRED_FEATURES = [
  "serviceWorker",
  "indexedDB",
  "fetch",
  "cryptoSubtle",
  "localStorage",
  "cssGrid",
  "intersectionObserver",
] as const;
export const OPTIONAL_FEATURES = [
  "webShare",
  "mediaDevices",
  "notifications",
  "backgroundSync",
  "wakeLock",
  "clipboard",
] as const;
export function parseUserAgent(ua: string): { browser: string; major: number; platform: string } {
  const m = (re: RegExp) => ua.match(re)?.[1];
  const platform = /android/i.test(ua)
    ? "android"
    : /iphone|ipad|ipod/i.test(ua)
      ? "ios"
      : /windows|macintosh|linux|cros/i.test(ua)
        ? "desktop"
        : "other";
  let b = "other",
    v: string | undefined;
  if ((v = m(/SamsungBrowser\/(\d+)/))) b = "samsung";
  else if ((v = m(/(?:Edg|EdgA|EdgiOS)\/(\d+)/))) b = "edge";
  else if ((v = m(/OPR\/(\d+)/))) b = "opera";
  else if ((v = m(/(?:Chrome|CriOS)\/(\d+)/))) b = "chrome";
  else if ((v = m(/(?:Firefox|FxiOS)\/(\d+)/))) b = "firefox";
  else if (/Safari\//.test(ua) && (v = m(/Version\/(\d+)/))) b = "safari";
  return { browser: b, major: Number(v ?? 0), platform };
}
export function compatibilityVerdict(
  browser: string,
  major: number,
  features: Record<string, boolean>,
): {
  verdict: "supported" | "limited" | "unsupported";
  missing: string[];
  optionalMissing: string[];
  reasons: string[];
} {
  const reasons: string[] = [];
  const min = MIN_BROWSERS[browser];
  const missing = REQUIRED_FEATURES.filter((f) => !features[f]);
  const optionalMissing = OPTIONAL_FEATURES.filter((f) => !features[f]);
  if (min == null) reasons.push(`${browser} is not on the tested list.`);
  else if (major < min) reasons.push(`${browser} ${major} is older than the minimum ${min}.`);
  if (missing.length) reasons.push(`Missing: ${missing.join(", ")}.`);
  const verdict =
    (min != null && major < min) || missing.length
      ? "unsupported"
      : min == null || optionalMissing.length >= 3
        ? "limited"
        : "supported";
  if (verdict === "limited" && optionalMissing.length)
    reasons.push(`Some extras are unavailable: ${optionalMissing.join(", ")}.`);
  return { verdict, missing: [...missing], optionalMissing: [...optionalMissing], reasons };
}
export function matrixReport(
  rows: { browser: string; browserMajor: number; platform: string; verdict: string }[],
) {
  const by = new Map<
    string,
    {
      browser: string;
      platform: string;
      versions: Set<number>;
      supported: number;
      limited: number;
      unsupported: number;
    }
  >();
  for (const r of rows) {
    const k = `${r.browser}|${r.platform}`;
    const a = by.get(k) ?? {
      browser: r.browser,
      platform: r.platform,
      versions: new Set<number>(),
      supported: 0,
      limited: 0,
      unsupported: 0,
    };
    a.versions.add(r.browserMajor);
    (a as any)[r.verdict]++;
    by.set(k, a);
  }
  return [...by.values()]
    .map((a) => ({
      browser: a.browser,
      platform: a.platform,
      devices: a.supported + a.limited + a.unsupported,
      minSeen: Math.min(...a.versions),
      maxSeen: Math.max(...a.versions),
      supported: a.supported,
      limited: a.limited,
      unsupported: a.unsupported,
    }))
    .sort((x, y) => y.devices - x.devices);
}
export const featuresOk = (f: unknown): f is Record<string, boolean> =>
  !!f &&
  typeof f === "object" &&
  Object.values(f as object).every((v) => typeof v === "boolean") &&
  Object.keys(f as object).length <= 40;

/* ---------- MOB030 privacy-safe analytics ---------- */
export const ANALYTICS_EVENTS = [
  "app_open",
  "lesson_open",
  "lesson_complete",
  "quiz_start",
  "quiz_submit",
  "download_start",
  "download_done",
  "sync_ok",
  "sync_fail",
  "push_open",
  "search",
  "offline_open",
] as const;
export const ANALYTICS_BUCKETS = [
  "all",
  "home",
  "courses",
  "lesson",
  "quiz",
  "downloads",
  "inbox",
  "profile",
  "live",
] as const;
export const K_ANON = 5;
export const analyticsProblems = (e: string, platform: string, bucket: string) => {
  const p: string[] = [];
  if (!(ANALYTICS_EVENTS as readonly string[]).includes(e)) p.push("Unknown event.");
  if (!["android", "ios", "web"].includes(platform)) p.push("Unknown platform.");
  if (!(ANALYTICS_BUCKETS as readonly string[]).includes(bucket)) p.push("Unknown screen.");
  return p;
};
export const honoursOptOut = (h: { dnt?: string | string[]; optOut?: boolean }) =>
  !(h.optOut || h.dnt === "1" || (Array.isArray(h.dnt) && h.dnt.includes("1")));
/** Cells with fewer than K events are merged into "other" so small groups cannot be singled out. */
export function suppress<T extends { event: string; platform: string; count: number }>(
  rows: T[],
  k = K_ANON,
) {
  const keep = rows.filter((r) => r.count >= k);
  const small = rows.filter((r) => r.count < k);
  const hidden = small.reduce((s, r) => s + r.count, 0);
  return { rows: keep, hiddenCells: small.length, hiddenEvents: hidden >= k ? hidden : 0 };
}
export const dayKey = (d: Date) => d.toISOString().slice(0, 10);
export const funnel = (counts: Record<string, number>, steps: string[]) =>
  steps.map((s, i) => ({
    step: s,
    count: counts[s] ?? 0,
    rate:
      i === 0 || !counts[steps[0]]
        ? 100
        : Math.round(((counts[s] ?? 0) / counts[steps[0]]) * 1000) / 10,
  }));
