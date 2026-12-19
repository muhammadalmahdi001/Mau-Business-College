// B3 HRM-028 / ROOT-026 — field-level minimisation of personnel records: masking for the legacy staff list, the policy view, and an audit that flags records holding more or worse than allowed.
import { prisma } from "./prisma.js";
import { audit, fail, people, nameOf, type Actor } from "./hr-common.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import {
  auditStaffRecord,
  FIELD_POLICY,
  hiddenFor,
  KIND_TEXT,
  maskRecord,
  resolveProblem,
} from "./hr-minimisation-rules.js";
import { DOMAIN_ROLES } from "./business-record-gate-rules.js";

/** Who may read full personnel records? HR roles pass the gate; other roles in the directory get a masked view. */
export function staffReadScope(actor: Actor): "full" | "masked" {
  return DOMAIN_ROLES.hr_personnel.includes(actor.role) ? "full" : "masked";
}

export async function gatedStaffList<T extends Record<string, unknown>>(
  actor: Actor,
  rows: T[],
): Promise<Partial<T>[]> {
  if (staffReadScope(actor) === "full") {
    await assertBusinessRecordAccess(actor, "hr_personnel");
    return rows;
  }
  await prisma.auditLog
    .create({
      data: {
        userId: actor.id,
        action: "B3_STAFF_LIST_MASKED",
        entityType: "BusinessRecord",
        entityId: "hr_personnel",
        metadata: { role: actor.role, rows: rows.length, hidden: hiddenFor(actor.role) },
      },
    })
    .catch(() => null);
  return rows.map((r) => maskRecord(actor.role, r));
}

export function policyView(role: string) {
  return {
    role,
    hiddenFromYou: hiddenFor(role),
    fields: FIELD_POLICY.map((f) => ({
      key: f.key,
      label: f.label,
      why: f.why,
      roles:
        f.roles === "everyone-with-access"
          ? ["Everyone with access"]
          : f.roles.map((r) => r.replace(/_/g, " ").toLowerCase()),
      youSeeIt: f.roles !== "everyone-with-access" && f.roles.includes(role),
    })),
  };
}

export async function runMinimisationAudit(actor: Actor) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { write: true });
  const staff = await prisma.staffProfile.findMany({
    select: {
      id: true,
      userId: true,
      fullName: true,
      department: true,
      title: true,
      nationalIdNo: true,
      hireDate: true,
      contractType: true,
      photoUrl: true,
    },
    take: 5000,
  });
  const trainerIds = await prisma.trainer.findMany({
    select: { userId: true, fullName: true },
    take: 2000,
  });
  const found = staff.flatMap((s) => auditStaffRecord(s));
  void trainerIds;
  let created = 0;
  for (const f of found) {
    const exists = await prisma.hrMinimisationFinding.findUnique({
      where: { fingerprint: f.fingerprint },
      select: { id: true, status: true },
    });
    if (exists) continue;
    await prisma.hrMinimisationFinding.create({
      data: { fingerprint: f.fingerprint, userId: f.userId, kind: f.kind, detail: f.detail },
    });
    created += 1;
  }
  await audit(actor, "MINIMISATION_AUDIT", "HrMinimisation", "audit", {
    checked: staff.length,
    created,
  });
  return { checked: staff.length, created };
}

export async function findings(actor: Actor, status = "open") {
  await assertBusinessRecordAccess(actor, "hr_personnel");
  const rows = await prisma.hrMinimisationFinding.findMany({
    where: { status },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const who = await people([...rows.map((r) => r.userId), ...rows.map((r) => r.resolvedById)]);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    kindText: KIND_TEXT[r.kind as keyof typeof KIND_TEXT] ?? r.kind,
    detail: r.detail,
    person: nameOf(who, r.userId, "Unknown"),
    status: r.status,
    note: r.note,
    handledBy: nameOf(who, r.resolvedById),
    at: r.createdAt.toISOString(),
  }));
}

export async function closeFinding(actor: Actor, id: string, to: string, note: string) {
  await assertBusinessRecordAccess(actor, "hr_personnel", { write: true });
  const f = await prisma.hrMinimisationFinding.findUnique({ where: { id } });
  if (!f) fail(404, "Finding not found.");
  const bad = resolveProblem(f.status, to, note);
  if (bad) fail(400, bad);
  await prisma.hrMinimisationFinding.update({
    where: { id },
    data: { status: to, note: note.trim(), resolvedById: actor.id, resolvedAt: new Date() },
  });
  await audit(actor, "MINIMISATION_FINDING_CLOSED", "HrMinimisation", id, { to });
  return { ok: true };
}

export async function minimisationSummary(actor: Actor) {
  await assertBusinessRecordAccess(actor, "hr_personnel");
  const g = await prisma.hrMinimisationFinding.groupBy({ by: ["status"], _count: { _all: true } });
  const masked = await prisma.auditLog.count({
    where: {
      action: "B3_STAFF_LIST_MASKED",
      createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) },
    },
  });
  const n = (s: string) => g.find((x) => x.status === s)?._count._all ?? 0;
  return {
    open: n("open"),
    resolved: n("resolved"),
    accepted: n("accepted"),
    maskedViewsLast30Days: masked,
  };
}
