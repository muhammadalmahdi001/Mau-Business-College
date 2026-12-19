// B10 — platform assurance. ROOT-015 data-protection control monitor, ROOT-016 permission-conflict report,
// ROOT-020 privileged-action alert rules, ROOT-021 configuration drift, RPT-010 data freshness.
import { createHash } from "node:crypto";
import { prisma } from "./prisma.js";
import { audit, fail, notify, type Actor } from "./b9-common.js";
import { reconcile } from "./b10-registry-service.js";

const db = prisma as any;
export const VIEW = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "ICT_ADMIN",
  "AUDITOR",
  "QA_OFFICER",
] as const;
export const MANAGE = ["SUPER_ADMIN", "PRINCIPAL", "ICT_ADMIN"] as const;
const DAY = 86400000;
const sha = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);

// ---------------------------------------------------------------- ROOT-015
export async function controls() {
  const now = new Date();
  const out: {
    key: string;
    label: string;
    status: "ok" | "warn" | "fail";
    metric: string;
    detail: string;
  }[] = [];
  const add = (
    key: string,
    label: string,
    bad: number,
    failIfBad: boolean,
    metric: string,
    detail: string,
  ) =>
    out.push({
      key,
      label,
      status: bad === 0 ? "ok" : failIfBad ? "fail" : "warn",
      metric,
      detail: bad === 0 ? "In order." : detail,
    });
  const reg = await db.b10Applicability.findFirst({
    where: { kind: "registration", status: "approved" },
    orderBy: { approvedAt: "desc" },
  });
  add(
    "registration",
    "Registration applicability assessed and in date",
    reg && reg.reviewDue > now ? 0 : 1,
    true,
    reg ? (reg.reviewDue > now ? "Current" : "Review overdue") : "None approved",
    reg ? "The assessment is past its review date." : "No approved registration assessment.",
  );
  const dpo = await db.b10DpoAppointment.findFirst({ where: { endDate: null } });
  add(
    "dpo",
    "Data protection officer appointed",
    dpo ? 0 : 1,
    false,
    dpo ? "Appointed" : "Nobody",
    "No active DPO appointment on record.",
  );
  const overdue = await db.dataRequest.count({
    where: { dueAt: { lt: now }, status: { notIn: ["completed", "rejected"] } },
  });
  add(
    "dsar",
    "Data subject requests answered on time",
    overdue,
    true,
    `${overdue} overdue`,
    `${overdue} request(s) are past their due date.`,
  );
  const noAssess = await db.securityIncident.findMany({
    where: { affectsPersonalData: true, status: { not: "closed" } },
    select: { id: true },
  });
  const assessed = new Set(
    (
      await db.b10HarmAssessment.findMany({
        where: { incidentId: { in: noAssess.map((x: any) => x.id) } },
        select: { incidentId: true },
      })
    ).map((x: any) => x.incidentId),
  );
  const missing = noAssess.filter((x: any) => !assessed.has(x.id)).length;
  add(
    "harm",
    "Open personal-data incidents have a harm assessment",
    missing,
    true,
    `${missing} without`,
    `${missing} open incident(s) involving personal data have no harm assessment.`,
  );
  const late = await db.securityIncident.count({
    where: { affectsPersonalData: true, notifyRegulatorBy: { lt: now }, regulatorNotifiedAt: null },
  });
  add(
    "regulator",
    "Regulator told within the deadline",
    late,
    true,
    `${late} late`,
    `${late} incident(s) are past the regulator deadline with no notification recorded.`,
  );
  const closed = await db.securityIncident.findMany({
    where: { affectsPersonalData: true, status: "closed" },
    select: { id: true },
  });
  const signed = new Set(
    (
      await db.b10IncidentReview.findMany({
        where: { status: "signed_off", incidentId: { in: closed.map((x: any) => x.id) } },
        select: { incidentId: true },
      })
    ).map((x: any) => x.incidentId),
  );
  const unrev = closed.filter((x: any) => !signed.has(x.id)).length;
  add(
    "review",
    "Closed personal-data incidents were reviewed",
    unrev,
    false,
    `${unrev} without`,
    `${unrev} closed incident(s) have no signed-off review.`,
  );
  const stale = await db.b10RecordChangeRequest.count({
    where: { status: "pending", createdAt: { lt: new Date(+now - 7 * DAY) } },
  });
  add(
    "changes",
    "Record changes approved within 7 days",
    stale,
    false,
    `${stale} waiting`,
    `${stale} record change(s) have waited over 7 days for approval.`,
  );
  const rec = await reconcile();
  add(
    "recon",
    "Learner records agree with their history",
    rec.open,
    false,
    `${rec.open} open`,
    `${rec.open} record discrepancy(ies) are unresolved.`,
  );
  const score = Math.round((out.filter((o) => o.status === "ok").length / out.length) * 100);
  return { generatedAt: now, score, controls: out };
}

// ---------------------------------------------------------------- ROOT-016
export async function conflicts() {
  const out: { kind: string; severity: "high" | "medium"; subject: string; detail: string }[] = [];
  const perms = await db.rolePermission.findMany();
  const by = new Map<string, any[]>();
  for (const p of perms) {
    const k = `${p.roleName}|${p.resourceType}`;
    by.set(k, [...(by.get(k) ?? []), p]);
  }
  for (const [k, ps] of by) {
    const [role, res] = k.split("|");
    const g = (a: string) => ps.some((p) => p.action === a && p.isGranted);
    const denied = (a: string) => ps.some((p) => p.action === a && !p.isGranted);
    const higher = ["WRITE", "APPROVE", "ADMIN", "DELETE"].filter(g);
    if (higher.length && !g("READ"))
      out.push({
        kind: "no_read",
        severity: "medium",
        subject: `${role} on ${res}`,
        detail: `Can ${higher.join(", ")} but ${denied("READ") ? "READ is explicitly denied" : "has no READ grant"}.`,
      });
    if (g("WRITE") && g("APPROVE") && ["FINANCE", "EXAM"].includes(res))
      out.push({
        kind: "segregation",
        severity: "high",
        subject: `${role} on ${res}`,
        detail:
          "Can both create (WRITE) and approve in a sensitive area; one person could do both steps.",
      });
    if (g("ADMIN") && denied("DELETE"))
      out.push({
        kind: "admin_denied_delete",
        severity: "medium",
        subject: `${role} on ${res}`,
        detail:
          "Has ADMIN but DELETE is explicitly denied; the two settings contradict each other.",
      });
  }
  const gr = await db.accessGrant.findMany({ where: { status: "active" } });
  const seen = new Map<string, any[]>();
  for (const x of gr) {
    const k = `${x.userId}|${x.scopeType}|${x.scopeId}`;
    seen.set(k, [...(seen.get(k) ?? []), x]);
    if (x.expiresAt && x.expiresAt < new Date())
      out.push({
        kind: "expired_grant",
        severity: "medium",
        subject: `${x.userId}`,
        detail: `Grant ${x.permission} on ${x.scopeType} expired ${x.expiresAt.toISOString().slice(0, 10)} but is still active.`,
      });
  }
  for (const [k, xs] of seen) {
    const p = xs.map((x) => x.permission);
    if (p.includes("grade") && p.includes("moderate"))
      out.push({
        kind: "segregation",
        severity: "high",
        subject: k.split("|")[0],
        detail: `Holds both grade and moderate on the same ${k.split("|")[1]}, so they would moderate their own marking.`,
      });
  }
  const users = await db.user.findMany({
    where: {
      id: {
        in: [
          ...new Set(out.filter((o) => /^c[a-z0-9]{20,}$/.test(o.subject)).map((o) => o.subject)),
        ] as string[],
      },
    },
    select: { id: true, email: true },
  });
  const em = new Map<string, string>(users.map((u: any) => [u.id, u.email]));
  return {
    checked: { permissions: perms.length, grants: gr.length },
    rows: out.map((o) => ({ ...o, subject: em.get(o.subject) ?? o.subject })),
  };
}

// ---------------------------------------------------------------- ROOT-020
export async function rules() {
  return (await db.b10AlertRule.findMany({ orderBy: { createdAt: "desc" } })).map((r: any) => ({
    id: r.id,
    name: r.name,
    actionPrefix: r.actionPrefix,
    notifyRoles: r.notifyRoles,
    active: r.active,
  }));
}
export async function addRule(
  actor: Actor,
  b: { name: string; actionPrefix: string; notifyRoles: string[] },
) {
  if (b.name.trim().length < 3) fail(400, "Name the rule.");
  if (b.actionPrefix.trim().length < 3)
    fail(400, "Enter the start of the action name to watch (3+ characters).");
  if (!b.notifyRoles.length) fail(400, "Choose who is told.");
  const ALLOWED = [
    "SUPER_ADMIN",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "ICT_ADMIN",
    "AUDITOR",
    "REGISTRAR",
    "QA_OFFICER",
  ];
  if (b.notifyRoles.some((x) => !ALLOWED.includes(x))) fail(400, "Choose roles from the list.");
  const ok = await db.user.count({ where: { role: { in: b.notifyRoles } } });
  if (!ok) fail(400, "Nobody holds those roles.");
  const r = await db.b10AlertRule.create({
    data: {
      name: b.name.trim(),
      actionPrefix: b.actionPrefix.trim(),
      notifyRoles: b.notifyRoles,
      createdById: actor.id,
    },
  });
  await audit(actor, "b10.alert-rule-add", r.id, { prefix: b.actionPrefix });
  return { id: r.id };
}
export async function toggleRule(actor: Actor, id: string, active: boolean) {
  const r = await db.b10AlertRule.findUnique({ where: { id } });
  if (!r) fail(404, "Rule not found.");
  await db.b10AlertRule.update({ where: { id }, data: { active } });
  await audit(actor, "b10.alert-rule-toggle", id, { active });
  return { ok: true };
}
export async function sweep(actor: Actor | null) {
  const since = new Date(Date.now() - 7 * DAY);
  let created = 0;
  let told = 0;
  for (const rule of await db.b10AlertRule.findMany({ where: { active: true } })) {
    const logs = await db.auditLog.findMany({
      where: { action: { startsWith: rule.actionPrefix }, createdAt: { gte: since } },
      orderBy: { createdAt: "asc" },
      take: 500,
    });
    for (const l of logs) {
      if (l.action.startsWith("b10.alert")) continue;
      const done = await db.b10AlertEvent.findUnique({
        where: { ruleId_auditId: { ruleId: rule.id, auditId: l.id } },
      });
      if (done) continue;
      const who = await db.user.findMany({
        where: { role: { in: rule.notifyRoles }, isActive: true, id: { not: l.userId ?? "" } },
        select: { id: true },
      });
      await db.b10AlertEvent.create({
        data: {
          ruleId: rule.id,
          auditId: l.id,
          action: l.action,
          actorId: l.userId,
          notified: who.length,
        },
      });
      await notify(
        who.map((u: any) => u.id),
        `Privileged action: ${l.action}`,
        `${rule.name}. Entity ${l.entityType} ${l.entityId}.`,
      );
      created++;
      told += who.length;
    }
  }
  if (actor) await audit(actor, "b10.alert-sweep", "sweep", { created });
  return { newAlerts: created, notified: told };
}
export async function events() {
  const rows = await db.b10AlertEvent.findMany({ orderBy: { createdAt: "desc" }, take: 100 });
  const rl = new Map<string, any>((await db.b10AlertRule.findMany()).map((r: any) => [r.id, r]));
  const us = await db.user.findMany({
    where: { id: { in: rows.map((r: any) => r.actorId).filter(Boolean) } },
    select: { id: true, email: true },
  });
  const em = new Map<string, string>(us.map((u: any) => [u.id, u.email]));
  return rows.map((r: any) => ({
    id: r.id,
    rule: rl.get(r.ruleId)?.name ?? "",
    action: r.action,
    actor: r.actorId ? (em.get(r.actorId) ?? "") : "system",
    notified: r.notified,
    at: r.createdAt,
  }));
}

// ---------------------------------------------------------------- ROOT-021
async function currentConfig(): Promise<Record<string, string>> {
  const c: Record<string, string> = {};
  for (const s of await db.systemSetting.findMany()) c[`setting:${s.key}`] = sha(s.value);
  for (const f of await db.featureFlag.findMany())
    c[`flag:${f.key}`] = sha([f.enabled, f.percent, f.roles, f.userIds]);
  for (const p of await db.rolePermission.findMany())
    c[`permission:${p.roleName}:${p.resourceType}:${p.action}`] = sha(p.isGranted);
  return c;
}
export async function drift() {
  const base = await db.b10ConfigBaseline.findFirst({
    where: { status: "approved" },
    orderBy: { approvedAt: "desc" },
  });
  const pending = await db.b10ConfigBaseline.findFirst({
    where: { status: "pending" },
    orderBy: { createdAt: "desc" },
  });
  const cur = await currentConfig();
  const items: { key: string; change: "changed" | "added" | "removed" }[] = [];
  if (base) {
    const b = base.snapshot as Record<string, string>;
    for (const k of Object.keys(cur)) {
      if (!(k in b)) items.push({ key: k, change: "added" });
      else if (b[k] !== cur[k]) items.push({ key: k, change: "changed" });
    }
    for (const k of Object.keys(b)) if (!(k in cur)) items.push({ key: k, change: "removed" });
  }
  return {
    baseline: base
      ? {
          id: base.id,
          approvedAt: base.approvedAt,
          items: Object.keys(base.snapshot).length,
          note: base.note,
        }
      : null,
    pending: pending
      ? {
          id: pending.id,
          createdById: pending.createdById,
          items: Object.keys(pending.snapshot).length,
          note: pending.note,
        }
      : null,
    currentItems: Object.keys(cur).length,
    drift: items.sort((a, b) => a.key.localeCompare(b.key)),
  };
}
export async function proposeBaseline(actor: Actor, note: string) {
  if (note.trim().length < 5) fail(400, "Say why this is the right baseline (5+ characters).");
  await db.b10ConfigBaseline.updateMany({
    where: { status: "pending" },
    data: { status: "superseded" },
  });
  const b = await db.b10ConfigBaseline.create({
    data: { snapshot: await currentConfig(), createdById: actor.id, note: note.trim() },
  });
  await audit(actor, "b10.baseline-propose", b.id, {});
  return { id: b.id };
}
export async function approveBaseline(actor: Actor, id: string) {
  const b = await db.b10ConfigBaseline.findUnique({ where: { id } });
  if (!b) fail(404, "Baseline not found.");
  if (b.status !== "pending") fail(409, `This baseline is ${b.status}.`);
  if (b.createdById === actor.id)
    fail(403, "You captured this baseline, so someone else must approve it.");
  await prisma.$transaction(async (tx: any) => {
    await tx.b10ConfigBaseline.updateMany({
      where: { status: "approved" },
      data: { status: "superseded" },
    });
    await tx.b10ConfigBaseline.update({
      where: { id },
      data: { status: "approved", approvedById: actor.id, approvedAt: new Date() },
    });
  });
  await audit(actor, "b10.baseline-approve", id, {});
  return { ok: true };
}

// ---------------------------------------------------------------- RPT-010
type FreshnessProbe = () => Promise<{ latest: Date | null; n: number }>;
const probe = (r: { _max: Record<string, Date | null>; _count: number }, col: string) => ({
  latest: r._max[col] ?? null,
  n: r._count,
});
// Typed aggregates (no raw SQL): each dataset names the model delegate and its timestamp column.
const SETS: { key: string; label: string; staleHours: number; run: FreshnessProbe }[] = [
  {
    key: "payments",
    label: "Fee payments",
    staleHours: 72,
    run: async () =>
      probe(await prisma.payment.aggregate({ _max: { paidAt: true }, _count: true }) as any, "paidAt"),
  },
  {
    key: "attendance",
    label: "Attendance records",
    staleHours: 48,
    run: async () =>
      probe(
        (await prisma.attendanceRecord.aggregate({ _max: { createdAt: true }, _count: true })) as any,
        "createdAt",
      ),
  },
  {
    key: "submissions",
    label: "Assessment submissions",
    staleHours: 168,
    run: async () =>
      probe(
        (await prisma.submission.aggregate({ _max: { submittedAt: true }, _count: true })) as any,
        "submittedAt",
      ),
  },
  {
    key: "invoices",
    label: "Invoices",
    staleHours: 720,
    run: async () =>
      probe((await prisma.invoice.aggregate({ _max: { createdAt: true }, _count: true })) as any, "createdAt"),
  },
  {
    key: "enrolments",
    label: "Enrolments",
    staleHours: 720,
    run: async () =>
      probe(
        (await prisma.enrollment.aggregate({ _max: { createdAt: true }, _count: true })) as any,
        "createdAt",
      ),
  },
  {
    key: "audit",
    label: "Audit log",
    staleHours: 24,
    run: async () =>
      probe((await prisma.auditLog.aggregate({ _max: { createdAt: true }, _count: true })) as any, "createdAt"),
  },
];
export async function freshness() {
  const now = Date.now();
  const rows = [];
  for (const s of SETS) {
    const r = [await s.run()];
    const latest = r[0].latest;
    const age = latest ? Math.floor((now - +new Date(latest)) / 3600000) : null;
    rows.push({
      key: s.key,
      label: s.label,
      latest,
      ageHours: age,
      staleAfterHours: s.staleHours,
      count: r[0].n,
      status: age === null ? "empty" : age > s.staleHours ? "stale" : "fresh",
    });
  }
  return { generatedAt: new Date(), rows };
}
