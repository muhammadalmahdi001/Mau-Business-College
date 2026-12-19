// A5 (CMP020) — writes a frozen copy of the programme's curriculum each time its version moves.
import { Prisma, PrismaClient } from "@prisma/client";

export async function snapshotProgramme(
  db: Pick<PrismaClient, "programme" | "unit" | "curriculumSnapshot">,
  programmeId: string,
  userId: string | null,
  action: "PROGRAMME_CHANGED" | "UNIT_ADDED" | "UNIT_CHANGED",
): Promise<void> {
  const p = await db.programme.findUnique({ where: { id: programmeId } });
  if (!p) return;
  const units = await db.unit.findMany({
    where: { programmeId },
    orderBy: [{ semester: "asc" }, { code: "asc" }],
  });
  const snapshot = {
    programme: {
      name: p.name,
      qualificationLevel: p.qualificationLevel,
      durationSemesters: p.durationSemesters,
      deliveryMode: p.deliveryMode,
      requiresAttachment: p.requiresAttachment,
    },
    units: units.map((u) => ({
      id: u.id,
      code: u.code,
      title: u.title,
      semester: u.semester,
      creditHours: u.creditHours,
      learningOutcomes: u.learningOutcomes,
      prerequisiteUnitIds: u.prerequisiteUnitIds,
    })),
  };
  await db.curriculumSnapshot.upsert({
    where: { programmeId_version: { programmeId, version: p.version } },
    create: {
      programmeId,
      version: p.version,
      action,
      changedById: userId,
      snapshot: snapshot as Prisma.InputJsonValue,
    },
    update: { action, changedById: userId, snapshot: snapshot as Prisma.InputJsonValue },
  });
}
