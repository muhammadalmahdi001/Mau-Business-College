// B2 HRM-001 — vacancies: draft, open, close, fill.
import { prisma } from "./prisma.js";
import { assertBusinessRecordAccess } from "./business-record-gate-service.js";
import { audit, fail, people, nameOf, type Actor } from "./hr-common.js";
import { vacancyProblem, vacancyTransitionProblem, vacancyAge } from "./hr-recruitment-rules.js";

type VacancyInput = {
  title: string;
  departmentId?: string | null;
  employmentType: string;
  headcount: number;
  description: string;
  requirements?: string[];
  closesAt?: string | null;
};

export async function createVacancy(actor: Actor, i: VacancyInput) {
  await assertBusinessRecordAccess(actor, "hr_recruitment", { write: true });
  const closes = i.closesAt ? new Date(i.closesAt) : null;
  const bad = vacancyProblem({ ...i, closesAt: closes, now: new Date() });
  if (bad) fail(400, bad);
  if (
    i.departmentId &&
    !(await prisma.department.findUnique({ where: { id: i.departmentId }, select: { id: true } }))
  )
    fail(404, "Department not found.");
  const v = await prisma.hrVacancy.create({
    data: {
      title: i.title.trim(),
      departmentId: i.departmentId ?? null,
      employmentType: i.employmentType,
      headcount: i.headcount,
      description: i.description.trim(),
      requirements: i.requirements ?? [],
      closesAt: closes,
      createdById: actor.id,
    },
  });
  await audit(actor, "VACANCY_CREATE", "HrVacancy", v.id, { title: v.title });
  return v;
}

export async function listVacancies(actor: Actor, status?: string) {
  await assertBusinessRecordAccess(actor, "hr_recruitment");
  const rows = await prisma.hrVacancy.findMany({
    where: status ? { status } : {},
    orderBy: { createdAt: "desc" },
    include: { candidates: { select: { stage: true } } },
    take: 200,
  });
  const depts = await prisma.department.findMany({
    where: { id: { in: rows.map((r) => r.departmentId).filter((x): x is string => !!x) } },
    select: { id: true, name: true },
  });
  const dn = new Map(depts.map((d) => [d.id, d.name]));
  const who = await people(rows.map((r) => r.createdById));
  const now = new Date();
  return rows.map((v) => {
    const age = vacancyAge(v.openedAt, v.closesAt, now);
    const hired = v.candidates.filter((c) => c.stage === "hired").length;
    return {
      id: v.id,
      title: v.title,
      department: v.departmentId ? (dn.get(v.departmentId) ?? null) : null,
      employmentType: v.employmentType,
      headcount: v.headcount,
      status: v.status,
      openedAt: v.openedAt,
      closesAt: v.closesAt,
      createdBy: nameOf(who, v.createdById),
      description: v.description,
      requirements: v.requirements,
      daysOpen: age.daysOpen,
      pastClosing: age.pastClosing && v.status === "open",
      hired,
      pipeline: {
        applied: v.candidates.filter((c) => c.stage === "applied").length,
        shortlisted: v.candidates.filter((c) => c.stage === "shortlisted").length,
        interview: v.candidates.filter((c) => c.stage === "interview").length,
        offer: v.candidates.filter((c) => c.stage === "offer").length,
        total: v.candidates.length,
      },
    };
  });
}

export async function moveVacancy(actor: Actor, id: string, to: string) {
  await assertBusinessRecordAccess(actor, "hr_recruitment", { write: true });
  const v = await prisma.hrVacancy.findUnique({
    where: { id },
    include: { candidates: { select: { stage: true } } },
  });
  if (!v) fail(404, "Vacancy not found.");
  const bad = vacancyTransitionProblem(
    v.status,
    to,
    v.candidates.filter((c) => c.stage === "hired").length,
    v.headcount,
  );
  if (bad) fail(409, bad);
  const now = new Date();
  await prisma.hrVacancy.update({
    where: { id },
    data: {
      status: to,
      openedAt: to === "open" && !v.openedAt ? now : v.openedAt,
      closedAt: ["closed", "filled", "cancelled"].includes(to) ? now : null,
    },
  });
  if (to === "cancelled")
    await prisma.hrCandidate.updateMany({
      where: { vacancyId: id, stage: { in: ["applied", "shortlisted", "interview", "offer"] } },
      data: { stage: "withdrawn" },
    });
  await audit(actor, "VACANCY_MOVE", "HrVacancy", id, { from: v.status, to });
  return { ok: true, status: to };
}
