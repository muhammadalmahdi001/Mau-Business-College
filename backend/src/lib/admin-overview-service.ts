// A19 — database side of the administrator overview (ADM001, ADM021-023, ADM025, ADM026, ADM030, ADM037, ADM039, DASH003).
// Rules live in admin-overview-rules.ts. This extends what routes/ops.ts already returns (metrics, /health/deps) and does not repeat it.
import { prisma } from "./prisma.js";
import { snapshot } from "./metrics.js";
import {
  AUDIT_EXPORT_MAX,
  activeByRole,
  adminActionWhere,
  auditCsvRows,
  auditWhere,
  bucketByDay,
  groupFailures,
  healthVerdict,
  mayExportAudit,
  mayViewAudit,
  mayViewOverview,
  summariseJobs,
  withNeverRun,
  type AuditFilters,
} from "./admin-overview-rules.js";

export class OverviewError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}
type Who = { id: string; role: string };
const DAY = 86_400_000;

async function timed<T>(fn: () => Promise<T>): Promise<{ ok: boolean; ms: number; value?: T }> {
  const t = Date.now();
  try {
    const value = await fn();
    return { ok: true, ms: Date.now() - t, value };
  } catch {
    return { ok: false, ms: Date.now() - t };
  }
}

/** DASH003, ADM001, ADM021, ADM022, ADM023, ADM025, ADM026, ADM039 — one call for the dashboard panel. */
export async function overview(actor: Who) {
  if (!mayViewOverview(actor.role))
    throw new OverviewError("Your role cannot open the LMS overview.", 403, "FORBIDDEN");
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * DAY);
  const fortnightAgo = new Date(now.getTime() - 14 * DAY);
  const monthAgo = new Date(now.getTime() - 30 * DAY);

  const db = await timed(() => prisma.$queryRaw`SELECT 1`);
  if (!db.ok)
    return {
      generatedAt: now.toISOString(),
      health: healthVerdict({
        dbOk: false,
        dbLatencyMs: db.ms,
        failingJobs: 0,
        stuckJobs: 0,
        failedEvents: 0,
        deadLetters: 0,
        pendingEvents: 0,
        unsentNotifications: 0,
      }),
      counts: null,
    };

  const [
    courses,
    publishedCourses,
    activeUsers,
    activeLast30,
    enrolments,
    submissionsWeek,
    ungraded,
    runs,
    failedEvents,
    pendingEvents,
    unsent,
    imports,
    exportsLogged,
    users,
    recentSubs,
    recentLogins,
  ] = await Promise.all([
    prisma.course.count(),
    prisma.course.count({ where: { publishedAt: { not: null } } }),
    prisma.user.count({ where: { isActive: true } }),
    prisma.user.count({ where: { isActive: true, lastLoginAt: { gte: monthAgo } } }),
    prisma.enrollment.count({ where: { status: "in_progress" } }),
    prisma.submission.count({ where: { isDraft: false, submittedAt: { gte: weekAgo } } }),
    prisma.submission.count({ where: { isDraft: false, score: null, gradedAt: null } }),
    prisma.scheduledJobRun.findMany({
      where: { startedAt: { gte: new Date(now.getTime() - 14 * DAY) } },
      orderBy: { startedAt: "desc" },
      take: 500,
      select: {
        job: true,
        trigger: true,
        startedAt: true,
        finishedAt: true,
        ok: true,
        error: true,
      },
    }),
    prisma.integrationEvent.findMany({
      where: { status: { in: ["FAILED", "DEAD_LETTER"] } },
      orderBy: { updatedAt: "desc" },
      take: 200,
      select: {
        eventId: true,
        eventType: true,
        status: true,
        attempts: true,
        lastError: true,
        updatedAt: true,
        direction: true,
      },
    }),
    prisma.integrationEvent.count({ where: { status: { in: ["PENDING", "PROCESSING"] } } }),
    prisma.notification.count({ where: { sentAt: null, channel: { not: "in_app" } } }),
    prisma.dataImportSession.findMany({
      orderBy: { createdAt: "desc" },
      take: 10,
      include: { importedByUser: { select: { email: true } } },
    }),
    prisma.auditLog.findMany({
      where: { action: "PERSONAL_DATA_EXPORTED" },
      orderBy: { createdAt: "desc" },
      take: 10,
      include: { user: { select: { email: true } } },
    }),
    prisma.user.findMany({
      where: { isActive: true },
      select: { role: true, lastLoginAt: true },
      take: 50_000,
    }),
    prisma.submission.findMany({
      where: { isDraft: false, submittedAt: { gte: fortnightAgo } },
      select: { submittedAt: true },
      take: 50_000,
    }),
    prisma.user.findMany({
      where: { lastLoginAt: { gte: fortnightAgo } },
      select: { lastLoginAt: true },
      take: 50_000,
    }),
  ]);

  const jobs = withNeverRun(summariseJobs(runs, now));
  const failing = jobs.filter((j) => j.state === "failing").length;
  const stuck = jobs.filter((j) => j.state === "stuck").length;
  const deadLetters = failedEvents.filter((e) => e.status === "DEAD_LETTER").length;
  const health = healthVerdict({
    dbOk: true,
    dbLatencyMs: db.ms,
    failingJobs: failing,
    stuckJobs: stuck,
    failedEvents: failedEvents.length - deadLetters,
    deadLetters,
    pendingEvents,
    unsentNotifications: unsent,
  });
  const m = snapshot() as unknown as Record<string, unknown>;

  return {
    generatedAt: now.toISOString(),
    counts: {
      courses,
      publishedCourses,
      activeUsers,
      activeUsersLast30Days: activeLast30,
      activeEnrolments: enrolments,
      submissionsThisWeek: submissionsWeek,
      awaitingMarking: ungraded,
    },
    health: {
      ...health,
      databaseMs: db.ms,
      uptimeSeconds: Math.round(process.uptime()),
      queue: { integrationWaiting: pendingEvents, notificationsUnsent: unsent },
    },
    performance: {
      process: m,
      note: "Request latency and error rate are per server process since it started; /api/ops/metrics has the full detail.",
    },
    jobs,
    integrationFailures: {
      total: failedEvents.length,
      deadLetters,
      groups: groupFailures(
        failedEvents.map((e) => ({
          ...e,
          direction: String(e.direction),
          status: String(e.status),
        })),
      ),
      recent: failedEvents
        .slice(0, 10)
        .map((e) => ({ ...e, lastError: e.lastError?.slice(0, 200) ?? null })),
    },
    dataJobs: {
      imports: imports.map((s) => ({
        id: s.id,
        type: s.importType,
        fileName: s.fileName,
        by: s.importedByUser.email,
        status: s.status,
        totalRows: s.totalRows,
        successRows: s.successRows,
        errorRows: s.errorRows,
        at: s.createdAt,
      })),
      exports: exportsLogged.map((e) => ({
        id: e.id,
        name: e.entityId,
        by: e.user?.email ?? "System",
        at: e.createdAt,
        rows: Number((e.metadata as { rows?: unknown } | null)?.rows ?? 0),
      })),
    },
    usage: {
      activeByRole: activeByRole(users, now, 30),
      submissionsPerDay: bucketByDay(
        recentSubs.map((s) => s.submittedAt),
        now,
        14,
      ),
      loginsPerDay: bucketByDay(
        recentLogins.flatMap((u) => (u.lastLoginAt ? [u.lastLoginAt] : [])),
        now,
        14,
      ),
      note: "Logins per day count each person's most recent sign-in only.",
    },
  };
}

function include() {
  return { user: { select: { email: true, role: true } } } as const;
}

/** ADM030 — search the audit log. */
export async function searchAudit(actor: Who, f: AuditFilters, opts: { adminOnly?: boolean } = {}) {
  if (!mayViewAudit(actor.role))
    throw new OverviewError("Your role cannot search the audit log.", 403, "FORBIDDEN");
  const where = { ...(auditWhere(f) as object), ...(opts.adminOnly ? adminActionWhere() : {}) };
  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: include(),
      orderBy: { createdAt: "desc" },
      skip: (f.page - 1) * f.pageSize,
      take: f.pageSize,
    }),
  ]);
  return { total, page: f.page, pageSize: f.pageSize, rows };
}

/** ADM030 / DATA029 — the same search as CSV rows. The export itself is audit-logged, with the filters used. */
export async function exportAudit(actor: Who, f: AuditFilters, opts: { adminOnly?: boolean } = {}) {
  if (!mayExportAudit(actor.role))
    throw new OverviewError("Your role cannot export the audit log.", 403, "FORBIDDEN");
  const where = { ...(auditWhere(f) as object), ...(opts.adminOnly ? adminActionWhere() : {}) };
  const rows = await prisma.auditLog.findMany({
    where,
    include: include(),
    orderBy: { createdAt: "desc" },
    take: AUDIT_EXPORT_MAX + 1,
  });
  const truncated = rows.length > AUDIT_EXPORT_MAX;
  const kept = rows.slice(0, AUDIT_EXPORT_MAX);
  await prisma.auditLog
    .create({
      data: {
        userId: actor.id,
        action: "PERSONAL_DATA_EXPORTED",
        entityType: "Export",
        entityId: opts.adminOnly ? "admin-actions-export" : "audit-log-export",
        metadata: {
          rows: kept.length,
          truncated,
          filters: {
            q: f.q ?? null,
            userId: f.userId ?? null,
            action: f.action ?? null,
            entityType: f.entityType ?? null,
            from: f.from?.toISOString() ?? null,
            to: f.to?.toISOString() ?? null,
          },
        },
      },
    })
    .catch(() => undefined);
  return { csvRows: auditCsvRows(kept), truncated };
}

/** Distinct values the audit filters offer, so the screen never asks a person to remember an action name. */
export async function auditFacets(actor: Who) {
  if (!mayViewAudit(actor.role))
    throw new OverviewError("Your role cannot search the audit log.", 403, "FORBIDDEN");
  const since = new Date(Date.now() - 90 * DAY);
  const [actions, entities] = await Promise.all([
    prisma.auditLog.groupBy({
      by: ["action"],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
      orderBy: { _count: { action: "desc" } },
      take: 60,
    }),
    prisma.auditLog.groupBy({
      by: ["entityType"],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
      orderBy: { _count: { entityType: "desc" } },
      take: 40,
    }),
  ]);
  return {
    actions: actions.map((a) => a.action),
    entityTypes: entities.map((e) => e.entityType),
    windowDays: 90,
  };
}
