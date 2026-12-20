import { forbidden } from "../../core/service";
import { C, C3 } from "../../runtime/collections";
import type { PortfolioDoc, StaffDoc } from "../../runtime/domain";
import {
  avg,
  clampInt,
  clock,
  countByDay,
  docs,
  groupBy,
  isoDay,
  lastDays,
  pct,
  round1,
  sum,
  topN,
  type Ctx,
} from "../dash-kit";

/* ------------------------------------------------------------------------------------------------
 * Administrator, registrar and quality views. These read the audit trail, health checks, file records,
 * retention holds and acceptance sign-offs that other services already write. They only count and group.
 * ---------------------------------------------------------------------------------------------- */

const ADMIN = ["system_admin", "institution_admin", "registrar", "qa_officer", "auditor"];
const SEC = ["system_admin", "institution_admin", "auditor"];
const QA = ["system_admin", "institution_admin", "qa_officer", "auditor"];
const need = (c: Ctx, roles: string[], what: string) => {
  if (!c.actor.roles.some((r) => roles.includes(r))) throw forbidden(`${what} is for another role`);
};

interface AuditRow {
  seq: number;
  at: string;
  payload: { actor?: string; action?: string; entity?: string; entityId?: string };
}
const auditRows = (c: Ctx): AuditRow[] =>
  c.app.store
    .list<AuditRow>(C.audit)
    .filter((x) => x.id !== "head")
    .map((x) => x.doc);

/** The same facts the health screen shows, read without that screen's administrator-only check so registrars and QA can see the summary. */
function healthFacts(c: Ctx) {
  const st = c.app.store;
  const last =
    st
      .list<{ at: string; status: string; probes: Array<{ name: string; ok: boolean }> }>(C.health)
      .sort((a, b) => b.id.localeCompare(a.id))[0]?.doc ?? null;
  const out = st.list<{ status: string }>(C.outbox).map((x) => x.doc);
  const backup =
    st
      .list<{ at?: string; finishedAt?: string }>(C.backups)
      .sort((a, b) => b.id.localeCompare(a.id))[0]?.doc ?? null;
  return {
    status: last?.status ?? "unknown",
    probes: last?.probes ?? [],
    queue: {
      pending: out.filter((o) => o.status === "pending").length,
      failed: out.filter((o) => o.status === "failed").length,
      sent: out.filter((o) => o.status === "sent").length,
    },
    lastBackup: backup ? { at: backup.finishedAt ?? backup.at ?? null } : null,
  };
}

export function adminDashboard(c: Ctx) {
  need(c, ADMIN, "this screen");
  const today = isoDay(clock(c));
  const days = lastDays(today, 14);
  const audit = auditRows(c);
  const perDay = countByDay(
    audit.map((a) => a.at),
    days,
  );
  const users = docs<{
    id: string;
    roles?: string[];
    role?: string;
    suspended?: boolean;
    lastLoginAt?: string;
  }>(c.app, C.users);
  const sessions = docs<{ id: string; expiresAt?: string; revokedAt?: string }>(c.app, C.sessions);
  const nowMs = clock(c).getTime();
  const activeSessions = sessions.filter(
    (s) => !s.revokedAt && (!s.expiresAt || Date.parse(s.expiresAt) > nowMs),
  );
  const staff = docs<StaffDoc>(c.app, C.staff);
  const health = healthFacts(c);
  const byRole = groupBy(users, (u) => u.role ?? u.roles?.[0] ?? "unknown");
  const actions = groupBy(
    audit.filter((a) => a.at >= days[0]),
    (a) => (a.payload?.action ?? "unknown").split(".")[0],
  );
  const portfolios = docs<PortfolioDoc>(c.app, C.portfolio);
  const backupAt = health.lastBackup?.at ?? null;
  return {
    updatedAt: clock(c).toISOString(),
    health: {
      status: health.status,
      probesFailing: health.probes.filter((p) => !p.ok).length,
      probes: health.probes.length,
      backupAt,
      backupAgeDays: backupAt ? Math.floor((nowMs - Date.parse(backupAt)) / 86_400_000) : null,
    },
    users: {
      total: users.length,
      suspended: users.filter((u) => u.suspended).length,
      byRole: Object.entries(byRole)
        .map(([role, list]) => ({ role, count: list.length }))
        .sort((a, b) => b.count - a.count),
      signedInRecently: users.filter(
        (u) => u.lastLoginAt && Date.parse(u.lastLoginAt) >= nowMs - 7 * 86_400_000,
      ).length,
    },
    sessions: { active: activeSessions.length },
    audit: {
      total: audit.length,
      perDay: days.map((d) => ({ day: d, count: perDay[d] ?? 0 })),
      families: Object.entries(actions)
        .map(([family, list]) => ({ family, count: list.length }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 8),
    },
    queue: health.queue,
    records: {
      portfolios: portfolios.length,
      staff: staff.length,
      units: c.app.store.list("curriculum.units").length,
    },
  };
}

/** Denied and failed activity: who is being refused, for what reason, and when. Useful before it becomes a problem. */
export function securityView(c: Ctx, query: URLSearchParams) {
  need(c, SEC, "the security view");
  const days = lastDays(isoDay(clock(c)), clampInt(query.get("days"), 14, 7, 60));
  const audit = auditRows(c).filter((a) => a.at >= days[0]);
  const denied = audit.filter((a) => (a.payload?.action ?? "").startsWith("service.denied"));
  const byReason = groupBy(denied, (a) => (a.payload?.action ?? "").split(":")[1] ?? "unknown");
  const byActor = groupBy(denied, (a) => a.payload?.actor ?? "unknown");
  const perDay = countByDay(
    denied.map((a) => a.at),
    days,
  );
  const sensitive = audit.filter((a) =>
    /^(admin\.|report\.export|user\.|role\.|retention\.|legal_hold|backup\.)/.test(
      a.payload?.action ?? "",
    ),
  );
  const failedMail = docs<{ status: string }>(c.app, C.outbox, (o) => o.status === "failed").length;
  return {
    days: days.length,
    denied: {
      total: denied.length,
      perDay: days.map((d) => ({ day: d, count: perDay[d] ?? 0 })),
      byReason: Object.entries(byReason)
        .map(([reason, list]) => ({ reason, count: list.length }))
        .sort((a, b) => b.count - a.count),
      topActors: topN(Object.entries(byActor), 5, ([, l]) => l.length).map(([actor, list]) => ({
        actor,
        count: list.length,
      })),
    },
    sensitive: {
      total: sensitive.length,
      recent: [...sensitive]
        .sort((a, b) => b.at.localeCompare(a.at))
        .slice(0, 10)
        .map((a) => ({
          at: a.at,
          actor: a.payload?.actor ?? "",
          action: a.payload?.action ?? "",
          entityId: a.payload?.entityId ?? "",
        })),
    },
    exports: audit.filter((a) => a.payload?.action === "report.export").length,
    failedNotifications: failedMail,
    chain: { entries: auditRows(c).length },
  };
}

/** Storage and retention: how much evidence is held, in what form, and what is on legal hold or proposed for disposal. */
export function storageView(c: Ctx) {
  need(c, ADMIN, "the storage view");
  const files = docs<{
    portfolioId?: string;
    sizeBytes?: number;
    mime?: string;
    evidenceId?: string;
  }>(c.app, C.fileMeta);
  const bytes = sum(files.map((f) => f.sizeBytes ?? 0));
  const kind = (m?: string) =>
    m?.startsWith("image/")
      ? "image"
      : m?.startsWith("video/")
        ? "video"
        : m?.startsWith("audio/")
          ? "audio"
          : "document";
  const byKind: Record<string, typeof files> = groupBy(files, (f) => kind(f.mime));
  const byPortfolio = Object.entries(groupBy(files, (f) => f.portfolioId ?? "none")).map(
    ([id, list]) => ({
      portfolioId: id,
      files: list.length,
      bytes: sum(list.map((f) => f.sizeBytes ?? 0)),
    }),
  );
  const holds = docs<{
    id: string;
    scope: string;
    targetId: string;
    reason: string;
    placedBy: string;
    releasedAt?: string;
  }>(c.app, C.legalHold);
  const disposals = docs<{ id: string; status: string; retainUntil?: string }>(c.app, C.disposal);
  const quarantine = c.app.store.list(C.quarantine).length;
  return {
    files: {
      count: files.length,
      bytes,
      meanBytes: files.length ? Math.round(bytes / files.length) : 0,
    },
    byKind: ["image", "video", "audio", "document"].map((k) => ({
      kind: k,
      files: (byKind[k] ?? []).length,
      bytes: sum((byKind[k] ?? []).map((f) => f.sizeBytes ?? 0)),
    })),
    heaviest: topN(byPortfolio, 5, (x) => x.bytes),
    holds: {
      active: holds.filter((h) => !h.releasedAt).length,
      released: holds.filter((h) => !!h.releasedAt).length,
      items: holds
        .filter((h) => !h.releasedAt)
        .slice(0, 8)
        .map((h) => ({ id: h.id, scope: h.scope, targetId: h.targetId, reason: h.reason })),
    },
    disposals: {
      proposed: disposals.filter((d) => d.status === "proposed").length,
      approved: disposals.filter((d) => d.status === "approved").length,
      done: disposals.filter((d) => d.status === "disposed" || d.status === "done").length,
    },
    quarantine,
    orphans: files.filter((f) => !f.evidenceId).length,
  };
}

/** Quality assurance: automated check runs and acceptance sign-offs recorded for each feature. */
export function qualityView(c: Ctx) {
  need(c, QA, "the quality view");
  const runs = docs<{
    runId: string;
    code?: string;
    profile?: string;
    ok?: boolean;
    failed?: number;
    startedAt?: string;
  }>(c.app, C3.qaRuns);
  const acc = docs<{ code: string; decision: string; at: string; by?: string }>(
    c.app,
    C3.acceptance,
  );
  const latest = new Map<string, { code: string; decision: string; at: string; by?: string }>();
  for (const a of [...acc].sort((x, y) => x.at.localeCompare(y.at))) latest.set(a.code, a);
  const decisions = [...latest.values()];
  const sorted = [...runs].sort((a, b) => (b.startedAt ?? "").localeCompare(a.startedAt ?? ""));
  const recent = sorted.slice(0, 20);
  const days = lastDays(isoDay(clock(c)), 14);
  const perDay = countByDay(
    runs.map((r) => r.startedAt),
    days,
  );
  return {
    runs: {
      total: runs.length,
      passed: runs.filter((r) => r.ok).length,
      failed: runs.filter((r) => r.ok === false).length,
      passRatePct: runs.length ? pct(runs.filter((r) => r.ok).length, runs.length) : null,
      perDay: days.map((d) => ({ day: d, count: perDay[d] ?? 0 })),
      recent: recent.slice(0, 8).map((r) => ({
        runId: r.runId,
        code: r.code ?? "",
        profile: r.profile ?? "",
        ok: r.ok ?? false,
        failed: r.failed ?? 0,
        at: r.startedAt ?? "",
      })),
      meanFailed: round1(avg(recent.map((r) => r.failed ?? 0)) ?? 0),
    },
    acceptance: {
      features: decisions.length,
      accepted: decisions.filter((d) => d.decision === "accept" || d.decision === "accepted")
        .length,
      rejected: decisions.filter((d) => d.decision === "reject" || d.decision === "rejected")
        .length,
      pending: decisions.filter(
        (d) => !["accept", "accepted", "reject", "rejected"].includes(d.decision),
      ).length,
      history: acc.length,
    },
    latest: decisions.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8),
  };
}
