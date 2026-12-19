// A31 EXTN016 / EXTN018 — institution-specific workflow settings and programme expansion from a template.
import { prisma } from "./prisma.js";
import { checkSettings, parseSettings, strandedOnDisable } from "./workflow-config-rules.js";
import { checkClone, newUnitCode, remapPrerequisites } from "./programme-expansion-rules.js";

const fail = (status: number, message: string): never => {
  throw Object.assign(new Error(message), { status });
};

export async function listWorkflows() {
  const defs = await prisma.workflowDefinition.findMany({
    include: { stages: { orderBy: { order: "asc" } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return defs.map((d) => ({
    id: d.id,
    name: d.name,
    category: d.category,
    isActive: d.isActive,
    stages: d.stages.map((s) => ({ order: s.order, name: s.name, approverRole: s.approverRole })),
    settings: parseSettings(d.settings),
  }));
}

export async function saveSettings(
  definitionId: string,
  disabledStageOrders: number[],
  actorId: string,
) {
  const d = await prisma.workflowDefinition.findUnique({
    where: { id: definitionId },
    include: { stages: true },
  });
  if (!d) fail(404, "Workflow not found.");
  const next = parseSettings({ disabledStageOrders });
  const bad = checkSettings(d!.stages, next);
  if (bad) fail(400, bad);
  const live = await prisma.workflowInstance.findMany({
    where: { definitionId, status: "in_progress" },
    select: { currentStageOrder: true },
  });
  const stranded = strandedOnDisable(
    live.map((i) => i.currentStageOrder),
    next,
  );
  if (stranded > 0)
    fail(
      409,
      `${stranded} request(s) are waiting on a stage you are disabling. Let them finish or cancel them first.`,
    );
  await prisma.workflowDefinition.update({
    where: { id: definitionId },
    data: { settings: next as object },
  });
  await prisma.auditLog.create({
    data: {
      userId: actorId,
      action: "WORKFLOW_SETTINGS_CHANGED",
      entityType: "WorkflowDefinition",
      entityId: definitionId,
    },
  });
  return { id: definitionId, settings: next };
}

export async function cloneProgramme(
  templateId: string,
  input: { name: string; slug: string; durationSemesters?: number | null },
  actorId: string,
) {
  const t = await prisma.programme.findUnique({
    where: { id: templateId },
    include: { units: true, competencies: true },
  });
  if (!t) fail(404, "Template programme not found.");
  const taken = !!(await prisma.programme.findUnique({
    where: { slug: input.slug },
    select: { id: true },
  }));
  const bad = checkClone(input, taken);
  if (bad) fail(400, bad);
  return prisma.$transaction(async (tx) => {
    const p = await tx.programme.create({
      data: {
        slug: input.slug,
        name: input.name.trim(),
        qualificationLevel: t!.qualificationLevel,
        durationSemesters: input.durationSemesters ?? t!.durationSemesters,
        deliveryMode: t!.deliveryMode,
        requiresAttachment: t!.requiresAttachment,
        awardingBodyId: t!.awardingBodyId,
        departmentId: t!.departmentId,
        approvalStatus: "pending",
        version: 1,
      },
    });
    const idMap = new Map<string, string>();
    for (const u of t!.units) {
      const nu = await tx.unit.create({
        data: {
          programmeId: p.id,
          code: newUnitCode(u.code, input.slug),
          title: u.title,
          semester: u.semester,
          creditHours: u.creditHours,
          learningOutcomes: u.learningOutcomes,
          prerequisiteUnitIds: [],
        },
      });
      idMap.set(u.id, nu.id);
    }
    for (const u of t!.units)
      if (u.prerequisiteUnitIds.length)
        await tx.unit.update({
          where: { id: idMap.get(u.id)! },
          data: { prerequisiteUnitIds: remapPrerequisites(u.prerequisiteUnitIds, idMap) },
        });
    for (const c of t!.competencies)
      await tx.competency.create({
        data: { programmeId: p.id, name: c.name, description: c.description },
      });
    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: "PROGRAMME_CLONED",
        entityType: "Programme",
        entityId: p.id,
      },
    });
    return {
      id: p.id,
      slug: p.slug,
      units: t!.units.length,
      competencies: t!.competencies.length,
      approvalStatus: p.approvalStatus,
    };
  });
}
