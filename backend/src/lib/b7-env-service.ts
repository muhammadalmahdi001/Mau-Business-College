// B7 ATT-003 employer verification: a checklist with notes, independent contact records, a different approver, validity and host limits.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-env-rules.js";

export const WORK = [
  "ATTACHMENT_OFFICER",
  "CAREER_OFFICER",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const DECIDE = [
  "ATTACHMENT_OFFICER",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const READ = [
  ...WORK,
  "AUDITOR",
  "QA_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
] as const;

async function latest(employerIds: string[]) {
  const vs = await prisma.b7EmployerVerification.findMany({
    where: { employerId: { in: employerIds } },
    orderBy: { createdAt: "desc" },
  });
  const m = new Map<string, (typeof vs)[number]>();
  for (const v of vs) if (!m.has(v.employerId)) m.set(v.employerId, v);
  return m;
}
export async function board(actor: Actor, q?: string, standing?: string) {
  may(READ, actor, "Employer verification is for attachment and quality staff.");
  const now = new Date();
  const emps = await prisma.employer.findMany({
    where: q ? { name: { contains: q, mode: "insensitive" } } : {},
    orderBy: { name: "asc" },
    take: 300,
  });
  const vs = await latest(emps.map((e) => e.id));
  const hosting = await prisma.attachmentPlacement.groupBy({
    by: ["employerId"],
    where: { status: { in: ["active", "pending"] } },
    _count: { _all: true },
  });
  const who = await people([...vs.values()].flatMap((v) => [v.requestedById, v.decidedById]));
  const items = emps
    .map((e) => {
      const v = vs.get(e.id) ?? null;
      const st = R.standing(v, now);
      const active = hosting.find((h) => h.employerId === e.id)?._count._all ?? 0;
      return {
        id: e.id,
        name: e.name,
        sector: e.sector,
        location: e.location,
        standing: st,
        verificationId: v?.id ?? null,
        status: v?.status ?? null,
        validUntil: v?.validUntil ?? null,
        insuranceUntil: v?.insuranceUntil ?? null,
        maxStudents: v?.maxStudents ?? 3,
        hosting: active,
        requestedBy: v ? nameOf(who, v.requestedById) : null,
        decidedBy: v?.decidedById ? nameOf(who, v.decidedById) : null,
        decisionNote: v?.decisionNote ?? null,
        checks: (v?.checks as R.Checks | undefined) ?? {},
      };
    })
    .filter((i) => !standing || i.standing === standing);
  return {
    checks: R.CHECKS,
    channels: R.CHANNELS,
    canWork: (WORK as readonly string[]).includes(actor.role),
    canDecide: (DECIDE as readonly string[]).includes(actor.role),
    tally: {
      verified: items.filter((i) => i.standing === "verified").length,
      expiring: items.filter((i) => i.standing === "expiring").length,
      expired: items.filter((i) => i.standing === "expired").length,
      unverifiedHosting: items.filter(
        (i) => ["none", "pending", "rejected", "expired"].includes(i.standing) && i.hosting > 0,
      ).length,
    },
    items,
  };
}
export async function contacts(actor: Actor, employerId: string) {
  may(READ, actor, "Employer verification is for attachment and quality staff.");
  const rows = await prisma.b7EmployerContact.findMany({
    where: { employerId },
    orderBy: { contactedAt: "desc" },
    take: 50,
  });
  const who = await people(rows.map((r) => r.recordedById));
  return {
    items: rows.map((r) => ({
      id: r.id,
      at: r.contactedAt,
      channel: r.channel,
      spokeTo: r.spokeTo,
      role: r.spokeToRole,
      independent: r.independent,
      summary: r.summary,
      by: nameOf(who, r.recordedById),
    })),
  };
}
export async function logContact(
  actor: Actor,
  employerId: string,
  i: {
    channel: string;
    spokeTo: string;
    spokeToRole: string;
    summary: string;
    contactedAt: Date;
    independent: boolean;
  },
) {
  may(WORK, actor, "Only attachment staff log employer contacts.");
  if (!(await prisma.employer.findUnique({ where: { id: employerId }, select: { id: true } })))
    fail(404, "Employer not found.");
  const bad = R.contactProblem(i, new Date());
  if (bad) fail(400, bad);
  const row = await prisma.b7EmployerContact.create({
    data: { employerId, ...i, recordedById: actor.id },
  });
  return { id: row.id };
}
/** Record the result of one check. Starts a verification the first time. */
export async function recordCheck(
  actor: Actor,
  employerId: string,
  checkId: string,
  c: { ok: boolean; note: string },
  insuranceUntil?: Date | null,
) {
  may(WORK, actor, "Only attachment staff run employer checks.");
  const bad = R.checkProblem(checkId, c);
  if (bad) fail(400, bad);
  if (checkId === "insurance" && c.ok && !insuranceUntil)
    fail(400, "Enter the date the injury cover expires.");
  const emp = await prisma.employer.findUnique({ where: { id: employerId }, select: { id: true } });
  if (!emp) fail(404, "Employer not found.");
  let v = (await latest([employerId])).get(employerId) ?? null;
  if (!v || ["verified", "rejected", "expired"].includes(v.status)) {
    v = await prisma.b7EmployerVerification.create({
      data: { employerId, status: "in_review", checks: {}, requestedById: actor.id },
    });
  }
  if (v.requestedById !== actor.id) fail(403, "These checks are being run by another officer.");
  const checks = {
    ...(v.checks as R.Checks),
    [checkId]: { ok: c.ok, note: c.note.trim(), at: new Date().toISOString() },
  };
  await prisma.b7EmployerVerification.update({
    where: { id: v.id },
    data: {
      checks,
      status: "in_review",
      ...(checkId === "insurance" && insuranceUntil ? { insuranceUntil } : {}),
    },
  });
  await audit(actor, "ENV_CHECK", "B7EmployerVerification", v.id, { check: checkId, ok: c.ok });
  return {
    verificationId: v.id,
    done: Object.keys(checks).length,
    of: R.CHECKS.filter((x) => x.required).length,
  };
}
export async function decide(
  actor: Actor,
  employerId: string,
  decision: "verify" | "reject",
  note: string,
  maxStudents?: number,
) {
  may(DECIDE, actor, "Only the attachment officer or senior staff decide.");
  const v = (await latest([employerId])).get(employerId);
  if (!v || v.status !== "in_review")
    fail(409, "There is no verification in review for this employer.");
  const now = new Date();
  if (decision === "reject") {
    if (note.trim().length < 20) fail(400, "Say why in at least 20 characters.");
    await prisma.b7EmployerVerification.update({
      where: { id: v.id },
      data: {
        status: "rejected",
        decidedById: actor.id,
        decidedAt: now,
        decisionNote: note.trim(),
      },
    });
    await audit(actor, "ENV_REJECT", "B7EmployerVerification", v.id);
    return { status: "rejected" };
  }
  const contacts = await prisma.b7EmployerContact.count({
    where: { employerId, independent: true },
  });
  const bad = R.verifyProblem({
    checks: v.checks as R.Checks,
    insuranceUntil: v.insuranceUntil,
    contacts,
    requestedById: v.requestedById,
    deciderId: actor.id,
    now,
  });
  if (bad) fail(400, bad);
  const limit = maxStudents ?? v.maxStudents;
  const lim = R.limitProblem(limit);
  if (lim) fail(400, lim);
  const until = R.validUntil(now, v.insuranceUntil);
  await prisma.b7EmployerVerification.update({
    where: { id: v.id },
    data: {
      status: "verified",
      decidedById: actor.id,
      decidedAt: now,
      validUntil: until,
      maxStudents: limit,
      decisionNote: note.trim() || null,
    },
  });
  await notify(
    [v.requestedById],
    "Employer verified",
    "An employer you checked has been approved as a host.",
  );
  await audit(actor, "ENV_VERIFY", "B7EmployerVerification", v.id);
  return { status: "verified", validUntil: until };
}
/** Marks verifications whose date has passed so they stop counting. */
export async function sweep(actor: Actor) {
  may(WORK, actor, "Only attachment staff run the sweep.");
  const now = new Date();
  const r = await prisma.b7EmployerVerification.updateMany({
    where: { status: "verified", validUntil: { lt: now } },
    data: { status: "expired" },
  });
  const soon = await prisma.b7EmployerVerification.findMany({
    where: {
      status: "verified",
      validUntil: { gte: now, lt: new Date(now.getTime() + 60 * 86_400_000) },
    },
  });
  await notify(
    soon.map((s) => s.decidedById),
    "Employer verification expiring",
    "An employer verification will expire within 60 days.",
  );
  return { expired: r.count, expiring: soon.length };
}
/** Placements whose host is not currently fit to host them. */
export async function readiness(actor: Actor) {
  may(READ, actor, "Employer verification is for attachment and quality staff.");
  const now = new Date();
  const ps = await prisma.attachmentPlacement.findMany({
    where: { status: { in: ["pending", "active"] } },
    include: {
      employer: { select: { name: true } },
      student: { select: { fullName: true, studentNumber: true } },
    },
    take: 400,
  });
  const vs = await latest([...new Set(ps.map((p) => p.employerId))]);
  const count = new Map<string, number>();
  for (const p of ps)
    if (p.status === "active") count.set(p.employerId, (count.get(p.employerId) ?? 0) + 1);
  const items = ps
    .map((p) => {
      const v = vs.get(p.employerId) ?? null;
      const rd = R.readiness({
        standing: R.standing(v, now),
        validUntil: v?.validUntil ?? null,
        placementEnd: p.endDate,
        maxStudents: v?.maxStudents ?? 3,
        activeStudents: Math.max(
          0,
          (count.get(p.employerId) ?? 0) - (p.status === "active" ? 1 : 0),
        ),
      });
      return {
        placementId: p.id,
        student: `${p.student.fullName} (${p.student.studentNumber})`,
        employer: p.employer.name,
        status: p.status,
        startDate: p.startDate,
        endDate: p.endDate,
        ready: rd.ready,
        reasons: rd.reasons,
      };
    })
    .sort((a, b) => Number(a.ready) - Number(b.ready));
  return { items, blocked: items.filter((i) => !i.ready).length };
}
