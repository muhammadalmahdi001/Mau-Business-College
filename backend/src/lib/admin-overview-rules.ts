// A19 (ADM001, ADM021-023, ADM025, ADM026, ADM030, ADM037, ADM039, DASH003) — pure rules for the administrator overview.
// No database or express imports: admin-overview-service.ts applies them, tests/lms-a19-admin-overview.test.ts proves them.

export type JobRunRow = {
  job: string;
  trigger: string;
  startedAt: Date;
  finishedAt: Date | null;
  ok: boolean;
  error: string | null;
};
export type JobState = "healthy" | "failing" | "stuck" | "never_run";
export type JobSummary = {
  job: string;
  state: JobState;
  lastStartedAt: Date;
  lastOkAt: Date | null;
  lastError: string | null;
  lastDurationMs: number | null;
  runs7d: number;
  failures7d: number;
};

/** A run with no finish time after this long is treated as stuck (jobs hold a 10 minute transaction at most). */
export const STUCK_AFTER_MS = 15 * 60 * 1000;
const DAY = 86_400_000;

/** ADM023 — one line per job from its recent runs (any order). The latest run decides the state. */
export function summariseJobs(runs: JobRunRow[], now: Date): JobSummary[] {
  const by = new Map<string, JobRunRow[]>();
  for (const r of runs) by.set(r.job, [...(by.get(r.job) ?? []), r]);
  const out: JobSummary[] = [];
  for (const [job, list] of by) {
    const sorted = [...list].sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    const last = sorted[0];
    const lastOk = sorted.find((r) => r.ok && r.finishedAt);
    const recent = sorted.filter((r) => now.getTime() - r.startedAt.getTime() <= 7 * DAY);
    let state: JobState = "healthy";
    if (!last.finishedAt)
      state = now.getTime() - last.startedAt.getTime() > STUCK_AFTER_MS ? "stuck" : "healthy";
    else if (!last.ok) state = "failing";
    out.push({
      job,
      state,
      lastStartedAt: last.startedAt,
      lastOkAt: lastOk?.finishedAt ?? null,
      lastError: last.ok ? null : last.error,
      lastDurationMs: last.finishedAt ? last.finishedAt.getTime() - last.startedAt.getTime() : null,
      runs7d: recent.length,
      failures7d: recent.filter((r) => r.finishedAt && !r.ok).length,
    });
  }
  const rank: Record<JobState, number> = { failing: 0, stuck: 1, never_run: 2, healthy: 3 };
  return out.sort((a, b) => rank[a.state] - rank[b.state] || a.job.localeCompare(b.job));
}

/** Jobs the portal is meant to run; the overview shows "never_run" for any with no history so a dead scheduler is visible. */
// Keep in step with JOBS in lib/reminder-jobs.ts (a test checks the two lists agree).
export const KNOWN_JOBS = [
  "fee-reminders",
  "logbook-reminders",
  "task-escalation",
  "scheduled-reports",
  "retention-purge",
  "assignment-reminders",
  "assessment-reminders",
  "course-notices",
  "at-risk-alerts",
] as const;

export function withNeverRun(
  summaries: JobSummary[],
  known: readonly string[] = KNOWN_JOBS,
): (JobSummary | { job: string; state: "never_run" })[] {
  const seen = new Set(summaries.map((s) => s.job));
  return [
    ...summaries,
    ...known.filter((k) => !seen.has(k)).map((job) => ({ job, state: "never_run" as const })),
  ];
}

export type HealthInput = {
  dbOk: boolean;
  dbLatencyMs: number;
  failingJobs: number;
  stuckJobs: number;
  failedEvents: number;
  deadLetters: number;
  pendingEvents: number;
  unsentNotifications: number;
};
export type Health = { status: "healthy" | "degraded" | "down"; reasons: string[] };

export const DB_SLOW_MS = 500;
export const QUEUE_WARN = 200;

/** ADM022 — one verdict plus the reasons, so the dashboard never shows a colour without saying why. */
export function healthVerdict(i: HealthInput): Health {
  if (!i.dbOk) return { status: "down", reasons: ["The database did not answer."] };
  const reasons: string[] = [];
  if (i.dbLatencyMs > DB_SLOW_MS) reasons.push(`Database is slow (${i.dbLatencyMs} ms).`);
  if (i.failingJobs)
    reasons.push(
      `${i.failingJobs} background job${i.failingJobs === 1 ? "" : "s"} failed on the last run.`,
    );
  if (i.stuckJobs)
    reasons.push(
      `${i.stuckJobs} background job${i.stuckJobs === 1 ? " has" : "s have"} been running for more than 15 minutes.`,
    );
  if (i.deadLetters)
    reasons.push(
      `${i.deadLetters} integration event${i.deadLetters === 1 ? " has" : "s have"} given up retrying.`,
    );
  else if (i.failedEvents)
    reasons.push(
      `${i.failedEvents} integration event${i.failedEvents === 1 ? "" : "s"} failed and will be retried.`,
    );
  if (i.pendingEvents > QUEUE_WARN)
    reasons.push(`Integration queue is long (${i.pendingEvents} waiting).`);
  if (i.unsentNotifications > QUEUE_WARN * 5)
    reasons.push(`${i.unsentNotifications} notifications are waiting to be sent.`);
  return { status: reasons.length ? "degraded" : "healthy", reasons };
}

// ---- ADM039 usage over time ------------------------------------------------------------------

export function dayKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Counts per UTC day for the last `days` days ending today, zero-filled, oldest first. */
export function bucketByDay(
  dates: Date[],
  now: Date,
  days: number,
): { day: string; count: number }[] {
  const n = Math.max(1, Math.min(90, Math.floor(days)));
  const counts = new Map<string, number>();
  for (const d of dates) counts.set(dayKey(d), (counts.get(dayKey(d)) ?? 0) + 1);
  const out: { day: string; count: number }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const k = dayKey(new Date(now.getTime() - i * DAY));
    out.push({ day: k, count: counts.get(k) ?? 0 });
  }
  return out;
}

/** Active users per role: signed in within `days` days. */
export function activeByRole(
  users: { role: string; lastLoginAt: Date | null }[],
  now: Date,
  days: number,
): { role: string; total: number; active: number }[] {
  const cutoff = now.getTime() - days * DAY;
  const m = new Map<string, { role: string; total: number; active: number }>();
  for (const u of users) {
    const row = m.get(u.role) ?? { role: u.role, total: 0, active: 0 };
    row.total++;
    if (u.lastLoginAt && u.lastLoginAt.getTime() >= cutoff) row.active++;
    m.set(u.role, row);
  }
  return [...m.values()].sort((a, b) => b.total - a.total || a.role.localeCompare(b.role));
}

// ---- ADM030 / ADM037 audit search ------------------------------------------------------------

export type AuditFilters = {
  q?: string;
  userId?: string;
  action?: string;
  entityType?: string;
  from?: Date;
  to?: Date;
  page: number;
  pageSize: number;
};
export const AUDIT_MAX_PAGE_SIZE = 200;
export const AUDIT_EXPORT_MAX = 20_000;

function oneDate(v: unknown, label: string, endOfDay: boolean): Date | undefined | string {
  if (v === undefined || v === "") return undefined;
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(v))
    return `${label} must be a date such as 2026-10-22.`;
  const d = new Date(v.length === 10 ? v + (endOfDay ? "T23:59:59.999Z" : "T00:00:00.000Z") : v);
  return Number.isNaN(d.getTime()) ? `${label} is not a real date.` : d;
}
const text = (v: unknown, max: number): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;

/** Query string -> filters, or a message the screen can show. Free text is capped, dates are checked, ranges must not be reversed. */
export function parseAuditFilters(
  query: Record<string, unknown>,
): { filters: AuditFilters } | { problem: string } {
  const from = oneDate(query.from, "From", false);
  if (typeof from === "string") return { problem: from };
  const to = oneDate(query.to, "To", true);
  if (typeof to === "string") return { problem: to };
  if (from && to && from > to) return { problem: "The From date is after the To date." };
  const page = Math.max(1, Math.floor(Number(query.page) || 1));
  const pageSize = Math.min(
    AUDIT_MAX_PAGE_SIZE,
    Math.max(1, Math.floor(Number(query.pageSize) || 50)),
  );
  return {
    filters: {
      q: text(query.q, 100),
      userId: text(query.userId, 60),
      action: text(query.action, 80),
      entityType: text(query.entityType, 60),
      from: from as Date | undefined,
      to: to as Date | undefined,
      page,
      pageSize,
    },
  };
}

/** The Prisma `where` for an audit search. `q` matches action, entity type, entity id or the actor's e-mail. */
export function auditWhere(f: AuditFilters): Record<string, unknown> {
  const and: Record<string, unknown>[] = [];
  if (f.userId) and.push({ userId: f.userId });
  if (f.action) and.push({ action: { contains: f.action, mode: "insensitive" } });
  if (f.entityType) and.push({ entityType: f.entityType });
  if (f.from || f.to)
    and.push({ createdAt: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) } });
  if (f.q)
    and.push({
      OR: [
        { action: { contains: f.q, mode: "insensitive" } },
        { entityType: { contains: f.q, mode: "insensitive" } },
        { entityId: { contains: f.q, mode: "insensitive" } },
        { user: { email: { contains: f.q, mode: "insensitive" } } },
      ],
    });
  return and.length ? { AND: and } : {};
}

export const AUDIT_CSV_HEAD = [
  "When (UTC)",
  "Actor",
  "Role",
  "Action",
  "Entity type",
  "Entity id",
  "Details",
] as const;

/** Keys that must never reach an export even if a caller put them in audit metadata. */
const SECRET_KEY = /pass(word)?|secret|token|authorization|api[-_]?key|otp|pin\b/i;
export function safeDetails(meta: unknown): string {
  if (meta === null || meta === undefined) return "";
  const clean = (v: unknown, depth: number): unknown => {
    if (depth > 3) return "…";
    if (Array.isArray(v)) return v.slice(0, 20).map((x) => clean(x, depth + 1));
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v as Record<string, unknown>)
          .slice(0, 30)
          .map(([k, x]) => [k, SECRET_KEY.test(k) ? "[hidden]" : clean(x, depth + 1)]),
      );
    return typeof v === "string" && v.length > 200 ? v.slice(0, 200) + "…" : v;
  };
  return JSON.stringify(clean(meta, 0)).slice(0, 600);
}

export type AuditRowIn = {
  createdAt: Date;
  action: string;
  entityType: string;
  entityId: string;
  metadata: unknown;
  user: { email: string; role: string } | null;
};
export function auditCsvRows(rows: AuditRowIn[]): (string | number)[][] {
  return [
    [...AUDIT_CSV_HEAD],
    ...rows.map((r) => [
      r.createdAt.toISOString(),
      r.user?.email ?? "System",
      r.user?.role ?? "",
      r.action,
      r.entityType,
      r.entityId,
      safeDetails(r.metadata),
    ]),
  ];
}

/** ADM037 — administrative actions are the audit rows written by staff with admin-type roles or admin-type actions. */
export const ADMIN_ROLES = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "REGISTRAR",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "HR_OFFICER",
  "QA_OFFICER",
] as const;
export function adminActionWhere(): Record<string, unknown> {
  return { user: { role: { in: [...ADMIN_ROLES] } } };
}

// ---- ADM025 integration failures -------------------------------------------------------------

export type FailedEvent = {
  eventId: string;
  eventType: string;
  status: string;
  attempts: number;
  lastError: string | null;
  updatedAt: Date;
  direction: string;
};
export function groupFailures(
  events: FailedEvent[],
): {
  eventType: string;
  direction: string;
  count: number;
  deadLetters: number;
  oldest: Date;
  lastError: string | null;
}[] {
  const m = new Map<
    string,
    {
      eventType: string;
      direction: string;
      count: number;
      deadLetters: number;
      oldest: Date;
      lastError: string | null;
      newest: Date;
    }
  >();
  for (const e of events) {
    const k = `${e.direction}|${e.eventType}`;
    const g = m.get(k) ?? {
      eventType: e.eventType,
      direction: e.direction,
      count: 0,
      deadLetters: 0,
      oldest: e.updatedAt,
      lastError: null,
      newest: new Date(0),
    };
    g.count++;
    if (e.status === "DEAD_LETTER") g.deadLetters++;
    if (e.updatedAt < g.oldest) g.oldest = e.updatedAt;
    if (e.updatedAt >= g.newest) {
      g.newest = e.updatedAt;
      g.lastError = e.lastError ? e.lastError.slice(0, 200) : null;
    }
    m.set(k, g);
  }
  return [...m.values()]
    .map(({ newest: _n, ...rest }) => rest)
    .sort((a, b) => b.deadLetters - a.deadLetters || b.count - a.count);
}

// ---- who may see what ------------------------------------------------------------------------
export const OVERVIEW_ROLES = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
] as const;
export const AUDIT_VIEW_ROLES = [
  "SUPER_ADMIN",
  "ICT_ADMIN",
  "AUDITOR",
  "REGULATORY_INSPECTOR",
  "PRINCIPAL",
] as const; // PRINCIPAL: the screen already admitted them; the old /api/audit route returned 403
export const AUDIT_EXPORT_ROLES = ["SUPER_ADMIN", "ICT_ADMIN", "AUDITOR"] as const;
export const mayViewOverview = (role: string) =>
  (OVERVIEW_ROLES as readonly string[]).includes(role);
export const mayViewAudit = (role: string) =>
  (AUDIT_VIEW_ROLES as readonly string[]).includes(role);
export const mayExportAudit = (role: string) =>
  (AUDIT_EXPORT_ROLES as readonly string[]).includes(role);
