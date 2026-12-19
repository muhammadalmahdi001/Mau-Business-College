// A33 GRD045 — freeze the gradebook at a moment (term end, before appeals), checksum it, and compare two snapshots.
import { prisma } from "./prisma.js";
import { diffSnapshots, snapshotChecksum, snapshotProblem } from "./a33-registry-rules.js";
import { audit, fail } from "./a33-kit.js";
import { buildGradebook } from "./gradebook-service.js";

export async function takeSnapshot(courseId: string, label: string, actorId: string) {
  const bad = snapshotProblem(label, await prisma.gradebookSnapshot.count({ where: { courseId } }));
  if (bad) fail(400, bad);
  const gb = await buildGradebook(courseId);
  if (!gb) return fail(404, "Course not found.");
  const payload = {
    course: gb.course,
    weights: gb.weights,
    passMark: gb.passMark,
    items: gb.items.map((i) => ({ id: i.id, title: i.title, totalMarks: i.totalMarks })),
    rows: gb.rows,
    takenAt: new Date().toISOString(),
  };
  const row = await prisma.gradebookSnapshot.create({
    data: {
      courseId,
      label: label.trim(),
      payload: payload as unknown as object,
      checksum: snapshotChecksum(payload),
      takenById: actorId,
    },
    select: { id: true, label: true, checksum: true, createdAt: true },
  });
  await audit(actorId, "GRADEBOOK_SNAPSHOT_TAKEN", "GradebookSnapshot", row.id);
  return row;
}
export const listSnapshots = (courseId: string) =>
  prisma.gradebookSnapshot.findMany({
    where: { courseId },
    orderBy: { createdAt: "desc" },
    select: { id: true, label: true, checksum: true, takenById: true, createdAt: true },
    take: 100,
  });
export async function compareSnapshots(aId: string, bId: string) {
  const [a, b] = await Promise.all([
    prisma.gradebookSnapshot.findUnique({ where: { id: aId } }),
    prisma.gradebookSnapshot.findUnique({ where: { id: bId } }),
  ]);
  if (!a || !b || a.courseId !== b.courseId)
    return fail(404, "Both snapshots must exist for the same course.");
  const rows = (s: typeof a) =>
    (
      (s.payload as { rows?: { studentId: string; overall?: { percent: number | null } }[] })
        .rows ?? []
    ).map((r) => ({ studentId: r.studentId, percent: r.overall?.percent ?? null }));
  return {
    from: a.label,
    to: b.label,
    intact:
      snapshotChecksum(a.payload) === a.checksum && snapshotChecksum(b.payload) === b.checksum,
    ...diffSnapshots(rows(a), rows(b)),
  };
}
export async function readSnapshot(id: string) {
  const s = await prisma.gradebookSnapshot.findUnique({ where: { id } });
  if (!s) return fail(404, "Snapshot not found.");
  return { ...s, intact: snapshotChecksum(s.payload) === s.checksum };
}
