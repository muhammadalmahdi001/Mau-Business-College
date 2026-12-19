// A31 CMP006/007/008/010/017/019/030 — competency map service.
import { prisma } from "./prisma.js";
import * as R from "./curriculum-map-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

async function competencyOrFail(id: string) {
  const c = await prisma.competency.findUnique({
    where: { id },
    select: { id: true, name: true, programmeId: true },
  });
  if (!c) fail(404, "Competency not found.");
  return c!;
}

export async function getMap(competencyId: string) {
  const c = await competencyOrFail(competencyId);
  const elements = await prisma.competencyElement.findMany({
    where: { competencyId },
    orderBy: { position: "asc" },
  });
  const criteria = await prisma.performanceCriterion.findMany({
    where: { elementId: { in: elements.map((e) => e.id) } },
    orderBy: { position: "asc" },
  });
  const links = await prisma.criterionAssessmentLink.findMany({
    where: { criterionId: { in: criteria.map((x) => x.id) } },
  });
  const asses = await prisma.assessment.findMany({
    where: { id: { in: [...new Set(links.map((l) => l.assessmentId))] } },
    select: { id: true, title: true },
  });
  const at = new Map(asses.map((a) => [a.id, a.title]));
  const assessors = await prisma.competencyAssessor.findMany({ where: { competencyId } });
  const users = await prisma.user.findMany({
    where: { id: { in: assessors.map((a) => a.userId) } },
    select: { id: true, email: true },
  });
  const em = new Map(users.map((u) => [u.id, u.email]));
  return {
    competency: { id: c.id, name: c.name },
    elements: elements.map((e) => ({
      ...e,
      criteria: criteria
        .filter((x) => x.elementId === e.id)
        .map((x) => ({
          ...x,
          assessments: links
            .filter((l) => l.criterionId === x.id)
            .map((l) => ({ id: l.assessmentId, title: at.get(l.assessmentId) ?? "" })),
        })),
    })),
    gaps: R.mappingGaps(
      criteria.map((x) => ({ id: x.id, elementId: x.elementId, kind: x.kind, text: x.text })),
      links,
    ),
    assessors: assessors.map((a) => ({
      id: a.id,
      userId: a.userId,
      email: em.get(a.userId) ?? "",
    })),
  };
}

export async function addElement(competencyId: string, text: string, actorId: string) {
  await competencyOrFail(competencyId);
  const bad = R.checkElement({ text });
  if (bad) fail(400, bad);
  const last = await prisma.competencyElement.aggregate({
    where: { competencyId },
    _max: { position: true },
  });
  return prisma.competencyElement.create({
    data: {
      competencyId,
      text: text.trim(),
      position: (last._max.position ?? 0) + 1,
      createdById: actorId,
    },
  });
}
export async function moveElement(elementId: string, toPosition: number) {
  const el = await prisma.competencyElement.findUnique({ where: { id: elementId } });
  if (!el) fail(404, "Element not found.");
  const all = await prisma.competencyElement.findMany({
    where: { competencyId: el!.competencyId },
    orderBy: { position: "asc" },
    select: { id: true },
  });
  const order = R.reorder(
    all.map((x) => x.id),
    elementId,
    toPosition,
  )!;
  await prisma.$transaction(
    order.map((id, i) =>
      prisma.competencyElement.update({ where: { id }, data: { position: i + 1 } }),
    ),
  );
  return { ok: true };
}
export async function deleteElement(elementId: string) {
  const crit = await prisma.performanceCriterion.findMany({
    where: { elementId },
    select: { id: true },
  });
  const used = await prisma.criterionAssessmentLink.count({
    where: { criterionId: { in: crit.map((c) => c.id) } },
  });
  if (used > 0) fail(409, "Assessments are mapped to this element's criteria. Unlink them first.");
  await prisma.$transaction([
    prisma.performanceCriterion.deleteMany({ where: { elementId } }),
    prisma.competencyElement.delete({ where: { id: elementId } }),
  ]);
  return { ok: true };
}
export async function addCriterion(elementId: string, input: { text: string; kind: string }) {
  if (
    !(await prisma.competencyElement.findUnique({ where: { id: elementId }, select: { id: true } }))
  )
    fail(404, "Element not found.");
  const bad = R.checkCriterion(input);
  if (bad) fail(400, bad);
  const last = await prisma.performanceCriterion.aggregate({
    where: { elementId },
    _max: { position: true },
  });
  return prisma.performanceCriterion.create({
    data: {
      elementId,
      text: input.text.trim(),
      kind: input.kind,
      position: (last._max.position ?? 0) + 1,
    },
  });
}
export async function deleteCriterion(criterionId: string) {
  if ((await prisma.criterionAssessmentLink.count({ where: { criterionId } })) > 0)
    fail(409, "An assessment checks this criterion. Unlink it first.");
  await prisma.performanceCriterion.delete({ where: { id: criterionId } });
  return { ok: true };
}

export async function linkAssessment(criterionId: string, assessmentId: string, actorId: string) {
  const cr = await prisma.performanceCriterion.findUnique({
    where: { id: criterionId },
    select: { id: true, elementId: true },
  });
  if (!cr) fail(404, "Criterion not found.");
  const el = await prisma.competencyElement.findUnique({
    where: { id: cr!.elementId },
    select: { competencyId: true },
  });
  const a = await prisma.assessment
    .findUnique({
      where: { id: assessmentId },
      select: { id: true, practicalChecklist: { select: { competencyId: true } } },
    })
    .catch(() => null);
  if (!a) fail(404, "Assessment not found.");
  const bad = R.checkLink(
    el!.competencyId,
    a!.practicalChecklist?.competencyId ? [a!.practicalChecklist.competencyId] : [],
  );
  if (bad) fail(400, bad);
  return prisma.criterionAssessmentLink.upsert({
    where: { criterionId_assessmentId: { criterionId, assessmentId } },
    create: { criterionId, assessmentId, linkedById: actorId },
    update: {},
  });
}
export async function unlinkAssessment(criterionId: string, assessmentId: string) {
  await prisma.criterionAssessmentLink.deleteMany({ where: { criterionId, assessmentId } });
  return { ok: true };
}

export async function addAssessor(competencyId: string, userId: string, actorId: string) {
  await competencyOrFail(competencyId);
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!u) fail(404, "User not found.");
  const existing = (
    await prisma.competencyAssessor.findMany({ where: { competencyId }, select: { userId: true } })
  ).map((x) => x.userId);
  const bad = R.checkAssessor(
    existing,
    userId,
    ["TRAINER", "EXAMINATION_OFFICER", "PROGRAMME_COORDINATOR", "DEPARTMENT_HEAD"].includes(
      u!.role,
    ),
  );
  if (bad) fail(409, bad);
  return prisma.competencyAssessor.create({
    data: { competencyId, userId, assignedById: actorId },
  });
}
export async function removeAssessor(id: string) {
  await prisma.competencyAssessor.delete({ where: { id } });
  return { ok: true };
}

export async function statusHistory(studentId: string, competencyId: string) {
  const rows = await prisma.competencyStatusEvent.findMany({
    where: { studentId, competencyId },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: rows.map((r) => r.byUserId).filter((x): x is string => !!x) } },
    select: { id: true, email: true },
  });
  const m = new Map(users.map((u) => [u.id, u.email]));
  return rows.map((r) => ({
    id: r.id,
    from: r.fromLevel,
    to: r.toLevel,
    by: r.byUserId ? (m.get(r.byUserId) ?? "") : "",
    reason: r.reason,
    at: r.createdAt,
  }));
}

export async function exportCsv(programmeId: string) {
  const p = await prisma.programme.findUnique({
    where: { id: programmeId },
    select: { name: true },
  });
  if (!p) fail(404, "Programme not found.");
  const comps = await prisma.competency.findMany({
    where: { programmeId },
    select: {
      id: true,
      name: true,
      unitCompetencies: { select: { unit: { select: { title: true } } } },
    },
  });
  const els = await prisma.competencyElement.findMany({
    where: { competencyId: { in: comps.map((c) => c.id) } },
    orderBy: { position: "asc" },
  });
  const crit = await prisma.performanceCriterion.findMany({
    where: { elementId: { in: els.map((e) => e.id) } },
    orderBy: { position: "asc" },
  });
  const links = await prisma.criterionAssessmentLink.findMany({
    where: { criterionId: { in: crit.map((c) => c.id) } },
  });
  const asses = await prisma.assessment.findMany({
    where: { id: { in: [...new Set(links.map((l) => l.assessmentId))] } },
    select: { id: true, title: true },
  });
  const at = new Map(asses.map((a) => [a.id, a.title]));
  const rows = crit.map((cr) => {
    const el = els.find((e) => e.id === cr.elementId)!;
    const co = comps.find((c) => c.id === el.competencyId)!;
    return {
      programme: p!.name,
      unit: co.unitCompetencies.map((u) => u.unit.title).join("; "),
      competency: co.name,
      element: el.text,
      criterionKind: cr.kind,
      criterion: cr.text,
      assessments: links
        .filter((l) => l.criterionId === cr.id)
        .map((l) => at.get(l.assessmentId) ?? ""),
    };
  });
  return R.mapToCsv(rows);
}

export async function listCompetencies() {
  const rows = await prisma.competency.findMany({
    select: { id: true, name: true, programme: { select: { id: true, name: true } } },
    orderBy: { name: "asc" },
    take: 400,
  });
  return rows.map((c) => ({
    id: c.id,
    name: c.name,
    programmeId: c.programme.id,
    programme: c.programme.name,
  }));
}
