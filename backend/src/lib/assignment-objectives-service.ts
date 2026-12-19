// A33 ASN006 — learning objectives for an assignment, shown to students and traceable to outcome codes.
import { prisma } from "./prisma.js";
import { objectivesProblem } from "./a33-assignment-rules.js";
import { audit, fail, teachingAssignment } from "./a33-kit.js";

export async function setObjectives(
  assignmentId: string,
  list: { text: string; outcomeCode?: string | null }[],
  actor: { id: string; role: string },
) {
  const a = await teachingAssignment(actor, assignmentId);
  const bad = objectivesProblem(list);
  if (bad) fail(400, bad);
  if (a.status === "ARCHIVED") fail(409, "Archived assignments cannot be edited.");
  await prisma.$transaction([
    prisma.assignmentObjective.deleteMany({ where: { assignmentId } }),
    prisma.assignmentObjective.createMany({
      data: list.map((o, i) => ({
        assignmentId,
        position: i + 1,
        text: o.text.trim(),
        outcomeCode: o.outcomeCode?.trim() || null,
        createdById: actor.id,
      })),
    }),
  ]);
  await audit(actor.id, "ASSIGNMENT_OBJECTIVES_SET", "Assignment", assignmentId, {
    count: list.length,
  });
  return listObjectives(assignmentId, actor);
}
export async function listObjectives(assignmentId: string, viewer?: { id: string; role: string }) {
  const a = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: { status: true },
  });
  if (!a) return fail(404, "Assignment not found.");
  if (viewer?.role === "STUDENT" && a.status !== "PUBLISHED") fail(404, "Assignment not found.");
  return prisma.assignmentObjective.findMany({
    where: { assignmentId },
    orderBy: { position: "asc" },
  });
}
