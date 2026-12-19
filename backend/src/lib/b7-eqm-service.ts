// B7 QMS-027 equality monitoring: students declare voluntarily; staff only ever see anonymous totals with small groups hidden.
import { prisma } from "./prisma.js";
import { audit, fail, nameOf, notify, people, type Actor } from "./gov-common.js";
import { may } from "./b6-util.js";
import * as R from "./b7-eqm-rules.js";

export const READ = [
  "QA_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGISTRAR",
  "AUDITOR",
  "SUPER_ADMIN",
] as const;
export const WORK = ["QA_OFFICER", "PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;

async function studentOf(actor: Actor) {
  const s = await prisma.student.findFirst({ where: { userId: actor.id }, select: { id: true } });
  if (!s) fail(403, "This page is for students.");
  return s;
}
export async function mine(actor: Actor) {
  const s = await studentOf(actor);
  const d = await prisma.b7EqualityDeclaration.findUnique({ where: { studentId: s.id } });
  return {
    genders: R.GENDERS,
    disability: R.DISABILITY,
    declaration:
      d && !d.withdrawnAt ? { gender: d.gender, disability: d.disability, at: d.consentAt } : null,
    withdrawn: !!d?.withdrawnAt,
  };
}
export async function declare(
  actor: Actor,
  i: { gender: string; disability: string; consent: boolean },
) {
  const s = await studentOf(actor);
  const bad = R.declarationProblem(i.gender, i.disability, i.consent);
  if (bad) fail(400, bad);
  await prisma.b7EqualityDeclaration.upsert({
    where: { studentId: s.id },
    create: { studentId: s.id, gender: i.gender, disability: i.disability, consentAt: new Date() },
    update: {
      gender: i.gender,
      disability: i.disability,
      consentAt: new Date(),
      withdrawnAt: null,
    },
  });
  await audit(actor, "EQM_DECLARE", "Student", s.id);
  return { saved: true };
}
export async function withdraw(actor: Actor) {
  const s = await studentOf(actor);
  const d = await prisma.b7EqualityDeclaration.findUnique({ where: { studentId: s.id } });
  if (!d || d.withdrawnAt) fail(409, "You have nothing on record to remove.");
  await prisma.b7EqualityDeclaration.update({
    where: { studentId: s.id },
    data: { gender: "prefer_not", disability: "prefer_not", withdrawnAt: new Date() },
  });
  await audit(actor, "EQM_WITHDRAW", "Student", s.id);
  return { removed: true };
}
export async function analysis(actor: Actor, programmeId?: string) {
  may(READ, actor, "Equality monitoring is for quality and senior staff.");
  const stu = await prisma.student.findMany({
    where: programmeId ? { programmeId } : {},
    select: { id: true, academicStatus: true },
  });
  const decl = await prisma.b7EqualityDeclaration.findMany({
    where: { studentId: { in: stu.map((s) => s.id) }, withdrawnAt: null },
  });
  const enr = await prisma.enrollment.findMany({
    where: { studentId: { in: stu.map((s) => s.id) } },
    select: { studentId: true, status: true },
  });
  const people: R.Person[] = stu.map((s) => {
    const d = decl.find((x) => x.studentId === s.id);
    const e = enr.filter((x) => x.studentId === s.id);
    return {
      gender: d && d.gender !== "prefer_not" ? d.gender : null,
      disability: d && d.disability !== "prefer_not" ? d.disability : null,
      kept: !["WITHDRAWN", "EXCLUDED"].includes(s.academicStatus),
      started: e.length,
      finished: e.filter((x) => ["completed", "failed"].includes(x.status)).length,
      passed: e.filter((x) => x.status === "completed").length,
    };
  });
  const a = R.analyse(people, stu.length);
  const progs = await prisma.programme.findMany({
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  await audit(actor, "EQM_VIEW", "EqualityMonitoring", programmeId ?? "all");
  return {
    ...a,
    students: stu.length,
    minGroup: R.MIN_GROUP,
    minCoverage: R.MIN_COVERAGE,
    ratioLimit: R.RATIO_LIMIT,
    metrics: R.METRICS,
    programmes: progs.map((p) => ({ id: p.id, label: p.name })),
    canWork: (WORK as readonly string[]).includes(actor.role),
  };
}
export async function reviews(actor: Actor) {
  may(READ, actor, "Equality monitoring is for quality and senior staff.");
  const rows = await prisma.b7EqualityReview.findMany({ orderBy: { dueAt: "asc" }, take: 100 });
  const who = await people(rows.map((r) => r.ownerId));
  const now = Date.now();
  return {
    items: rows.map((r) => ({
      id: r.id,
      period: r.period,
      metric: r.metric,
      characteristic: r.characteristic,
      finding: r.finding,
      action: r.action,
      owner: nameOf(who, r.ownerId),
      dueAt: r.dueAt,
      status: r.status,
      late: r.status === "open" && r.dueAt.getTime() < now,
      outcomeNote: r.outcomeNote,
    })),
  };
}
export async function addReview(
  actor: Actor,
  i: {
    metric: string;
    characteristic: string;
    finding: string;
    action: string;
    ownerId: string;
    dueAt: Date;
  },
) {
  may(WORK, actor, "Only quality or senior staff record equality actions.");
  const bad = R.actionProblem({ ...i, now: new Date() });
  if (bad) fail(400, bad);
  if (
    !R.METRICS.some((m) => m.id === i.metric) ||
    !["gender", "disability"].includes(i.characteristic)
  )
    fail(400, "Choose the measure and characteristic from the list.");
  if (
    !(await prisma.user.findFirst({
      where: { id: i.ownerId, isActive: true },
      select: { id: true },
    }))
  )
    fail(404, "Choose an owner from the list.");
  const d = new Date();
  const row = await prisma.b7EqualityReview.create({
    data: {
      ...i,
      period: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`,
      createdById: actor.id,
    },
  });
  await notify(
    [i.ownerId],
    "An equality action was assigned",
    `An action is due ${i.dueAt.toISOString().slice(0, 10)}.`,
  );
  return { id: row.id };
}
export async function closeReview(
  actor: Actor,
  id: string,
  status: "actioned" | "closed",
  note: string,
) {
  may(WORK, actor, "Only quality or senior staff update equality actions.");
  const r = await prisma.b7EqualityReview.findUnique({ where: { id } });
  if (!r || r.status === "closed") fail(404, "Open action not found.");
  if (note.trim().length < 20) fail(400, "Describe what happened in at least 20 characters.");
  if (status === "closed" && r.status !== "actioned") fail(409, "Mark it actioned before closing.");
  await prisma.b7EqualityReview.update({
    where: { id },
    data: { status, outcomeNote: note.trim() },
  });
  return { status };
}
export async function owners(actor: Actor) {
  may(READ, actor, "Equality monitoring is for quality and senior staff.");
  const u = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { in: [...READ, "DEPARTMENT_HEAD", "PROGRAMME_COORDINATOR"] as never[] },
    },
    select: { id: true },
  });
  const who = await people(u.map((x) => x.id));
  return {
    items: u
      .map((x) => ({ id: x.id, label: nameOf(who, x.id) }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}
