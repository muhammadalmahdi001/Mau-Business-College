// A39 ADM — pure rules for the admin console closers. `now` is always passed in; nothing here touches the database.
import { redactSecrets, stableJson } from "./a39-bkp-rules.js";

/** ADM007: course categories form a tree at most four levels deep. */
export const MAX_CATEGORY_DEPTH = 4;
export const categoryProblem = (c: { code: string; name: string }): string | null =>
  !/^[A-Z0-9][A-Z0-9_-]{1,19}$/.test(c.code.trim())
    ? "Code is 2-20 capital letters, digits, - or _."
    : c.name.trim().length < 3
      ? "Give the category a name."
      : null;
export function categoryWouldCycle(
  parentOf: Record<string, string | null>,
  id: string,
  newParent: string | null,
): boolean {
  let cur = newParent;
  const seen = new Set<string>();
  while (cur) {
    if (cur === id) return true;
    if (seen.has(cur)) return true;
    seen.add(cur);
    cur = parentOf[cur] ?? null;
  }
  return false;
}
export function depthOf(parentOf: Record<string, string | null>, id: string | null): number {
  let d = 0,
    cur = id;
  const seen = new Set<string>();
  while (cur && !seen.has(cur)) {
    seen.add(cur);
    d++;
    cur = parentOf[cur] ?? null;
  }
  return d;
}
export function categoryTree<
  T extends { id: string; parentId: string | null; sortOrder: number; name: string },
>(rows: T[]): (T & { children: unknown[] })[] {
  const by = new Map(rows.map((r) => [r.id, { ...r, children: [] as unknown[] }]));
  const roots: (T & { children: unknown[] })[] = [];
  for (const r of by.values()) {
    const p = r.parentId ? by.get(r.parentId) : null;
    (p ? p.children : roots).push(r);
  }
  const sort = (xs: { sortOrder: number; name: string; children: unknown[] }[]) => {
    xs.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
    xs.forEach((x) => sort(x.children as never));
  };
  sort(roots as never);
  return roots;
}

/** ADM016: monthly AI budget, measured in requests and characters. */
export const budgetProblem = (b: {
  monthlyRequests: number;
  monthlyChars: number;
  alertPct: number;
}): string | null =>
  !Number.isInteger(b.monthlyRequests) || b.monthlyRequests < 0 || b.monthlyRequests > 10_000_000
    ? "Monthly requests: a whole number up to 10 million (0 blocks the feature)."
    : !Number.isInteger(b.monthlyChars) || b.monthlyChars < 0
      ? "Monthly characters cannot be negative."
      : !Number.isInteger(b.alertPct) || b.alertPct < 10 || b.alertPct > 100
        ? "Alert at 10-100% of the budget."
        : null;
export function budgetStatus(
  used: { requests: number; chars: number },
  b: { monthlyRequests: number; monthlyChars: number; alertPct: number },
) {
  const pct = (u: number, l: number) => (l === 0 ? (u > 0 ? 100 : 0) : Math.round((u / l) * 100));
  const r = pct(used.requests, b.monthlyRequests),
    c = b.monthlyChars ? pct(used.chars, b.monthlyChars) : 0,
    worst = Math.max(r, c);
  return {
    requestsPct: r,
    charsPct: c,
    level:
      worst >= 100 ? ("over" as const) : worst >= b.alertPct ? ("warn" as const) : ("ok" as const),
  };
}
export const monthStart = (now: Date) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

/** ADM018: privacy policy versions. */
export const policyDocProblem = (
  p: { title: string; body: string; contactEmail: string; effectiveFrom: Date },
  now: Date,
): string | null =>
  p.title.trim().length < 5
    ? "Give the policy a title."
    : p.body.trim().length < 200
      ? "The policy text needs at least 200 characters."
      : !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.contactEmail)
        ? "Give a privacy contact email."
        : p.effectiveFrom.getTime() < now.getTime() - 86_400_000
          ? "The effective date cannot be in the past."
          : null;
export const policyInForce = <T extends { status: string; effectiveFrom: Date }>(
  rows: T[],
  now: Date,
): T | null =>
  rows
    .filter((r) => r.status === "published" && r.effectiveFrom <= now)
    .sort((a, b) => b.effectiveFrom.getTime() - a.effectiveFrom.getTime())[0] ?? null;
export const mustReaccept = (
  acceptedVersion: number | null,
  current: { version: number; requiresReaccept: boolean } | null,
) => !!current && current.requiresReaccept && (acceptedVersion ?? 0) < current.version;

/** ADM024/027: failed jobs and scheduled tasks. */
export const JOB_SOURCES = ["media", "scheduled"] as const;
export const noteProblem = (n: { source: string; action: string; note: string }): string | null =>
  !(JOB_SOURCES as readonly string[]).includes(n.source)
    ? "Source is media or scheduled."
    : !["retried", "dismissed", "escalated"].includes(n.action)
      ? "Action is retried, dismissed or escalated."
      : n.action !== "retried" && n.note.trim().length < 5
        ? "Say why the job is being dismissed or escalated."
        : null;
export function taskHealth(
  t: { lastRunAt: Date | null; lastOk: boolean | null; paused: boolean },
  now: Date,
  maxAgeHours: number,
): "paused" | "never_ran" | "failing" | "stale" | "healthy" {
  if (t.paused) return "paused";
  if (!t.lastRunAt) return "never_ran";
  if (t.lastOk === false) return "failing";
  return now.getTime() - t.lastRunAt.getTime() > maxAgeHours * 3_600_000 ? "stale" : "healthy";
}
export const taskNameProblem = (name: string) =>
  /^[a-z0-9][a-z0-9:_.-]{1,59}$/i.test(name)
    ? null
    : "Task names are 2-60 letters, digits or : _ . -";

/** ADM028: maintenance history. */
export const windowMinutes = (w: { startsAt: Date; endsAt: Date }) =>
  Math.max(0, Math.round((w.endsAt.getTime() - w.startsAt.getTime()) / 60_000));
export const windowState = (w: { startsAt: Date; endsAt: Date; active: boolean }, now: Date) =>
  !w.active ? "cancelled" : now < w.startsAt ? "upcoming" : now < w.endsAt ? "running" : "finished";

/** ADM035: configuration changes need a second person. */
export const CONFIG_BLOCKED =
  /(secret|token|password|passphrase|apikey|api_key|private|credential|encryption)/i;
export const changeRequestProblem = (c: { key: string; reason: string }): string | null =>
  c.key.trim().length < 3
    ? "Name the setting to change."
    : CONFIG_BLOCKED.test(c.key)
      ? "Secrets and keys cannot be changed through this queue; set them on the server."
      : c.reason.trim().length < 10
        ? "Give a reason of at least 10 characters."
        : null;
export const mayDecide = (requestedById: string, decidedById: string) =>
  requestedById !== decidedById;

/** ADM036: time-boxed delegation of an administration area. */
export const AREAS = [
  "settings_view",
  "flags_manage",
  "backup_view",
  "config_export",
  "maintenance_manage",
  "categories_manage",
] as const;
export const areaDelegationProblem = (
  d: { delegatorId: string; delegateId: string; area: string; expiresAt: Date },
  now: Date,
): string | null =>
  d.delegatorId === d.delegateId
    ? "You cannot delegate to yourself."
    : !(AREAS as readonly string[]).includes(d.area)
      ? `Area is one of ${AREAS.join(", ")}.`
      : d.expiresAt <= now
        ? "The end time must be in the future."
        : d.expiresAt.getTime() - now.getTime() > 30 * 86_400_000
          ? "Delegate for at most 30 days."
          : null;
export const delegationActive = (d: { expiresAt: Date; revokedAt: Date | null }, now: Date) =>
  !d.revokedAt && d.expiresAt > now;

/** ADM032: course archival. */
export const archiveProblem = (reason: string): string | null =>
  reason.trim().length < 10 ? "Give a reason of at least 10 characters." : null;

/** ADM034: accessibility compliance items. */
export const A11Y_AREAS = [
  "captions",
  "alt_text",
  "keyboard",
  "contrast",
  "screen_reader",
  "documents",
  "forms",
  "other",
] as const;
export const a11yProblem = (i: { area: string; issue: string; severity: string }): string | null =>
  !(A11Y_AREAS as readonly string[]).includes(i.area)
    ? `Area is one of ${A11Y_AREAS.join(", ")}.`
    : i.issue.trim().length < 10
      ? "Describe the barrier in at least 10 characters."
      : !["low", "medium", "high", "critical"].includes(i.severity)
        ? "Severity is low, medium, high or critical."
        : null;
export function a11ySummary(
  items: { status: string; severity: string; dueAt: Date | null; area: string }[],
  now: Date,
) {
  const open = items.filter((i) => i.status !== "resolved");
  const overdue = open.filter((i) => i.dueAt && i.dueAt < now);
  const by: Record<string, number> = {};
  for (const i of open) by[i.severity] = (by[i.severity] ?? 0) + 1;
  const total = items.length,
    done = total - open.length;
  return {
    total,
    open: open.length,
    overdue: overdue.length,
    bySeverity: by,
    resolvedPct: total ? Math.round((done / total) * 100) : 100,
    blocking: (by.critical ?? 0) + (by.high ?? 0) > 0,
  };
}
export const a11yDueDefault = (severity: string, now: Date) =>
  new Date(
    now.getTime() + ({ critical: 7, high: 14, medium: 30, low: 90 }[severity] ?? 30) * 86_400_000,
  );

/** ADM040: configuration export. */
export const exportEnvelope = (payload: Record<string, unknown>, now: Date, by: string) => {
  const clean = redactSecrets(payload) as Record<string, unknown>;
  return {
    generatedAt: now.toISOString(),
    generatedBy: by,
    entries: Object.keys(clean).length,
    config: clean,
    checksumInput: stableJson(clean),
  };
};
export const exportScopeProblem = (sections: string[]): string | null => {
  const ok = ["settings", "flags", "policies", "locales", "categories"];
  return !sections.length
    ? "Choose at least one section."
    : sections.find((s) => !ok.includes(s))
      ? `Sections: ${ok.join(", ")}.`
      : null;
};
