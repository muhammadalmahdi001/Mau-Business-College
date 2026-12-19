// A33 ASN023 — draft saving: autosave with a revision number so two tabs cannot silently overwrite each other; the draft is cleared when the work is handed in.
import { prisma } from "./prisma.js";
import { draftSaveProblem } from "./a33-assignment-rules.js";
import { enrolledInAssignment, fail } from "./a33-kit.js";

export async function saveDraft(
  assignmentId: string,
  input: { text: string | null; fileAssetIds: string[]; expectedRevision: number | null },
  userId: string,
) {
  const a = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: {
      courseId: true,
      status: true,
      allowText: true,
      allowFiles: true,
      cutoffAt: true,
      dueAt: true,
      lateMode: true,
    },
  });
  if (!a || a.status !== "PUBLISHED") return fail(404, "Assignment not found.");
  await enrolledInAssignment(userId, a.courseId);
  if (input.text && !a.allowText) fail(400, "This assignment does not take written answers.");
  if (input.fileAssetIds.length && !a.allowFiles) fail(400, "This assignment does not take files.");
  if (a.lateMode === "NONE" && Date.now() > a.dueAt.getTime())
    fail(409, "The deadline has passed; this draft can no longer be saved.");
  const cur = await prisma.assignmentDraft.findUnique({
    where: { assignmentId_studentUserId: { assignmentId, studentUserId: userId } },
  });
  const bad = draftSaveProblem({
    text: input.text,
    fileCount: input.fileAssetIds.length,
    expectedRevision: input.expectedRevision,
    currentRevision: cur?.revision ?? null,
  });
  if (bad) fail(409, bad);
  const data = {
    text: input.text,
    fileAssetIds: input.fileAssetIds as unknown as object,
    savedAt: new Date(),
  };
  return cur
    ? prisma.assignmentDraft.update({
        where: { id: cur.id },
        data: { ...data, revision: { increment: 1 } },
      })
    : prisma.assignmentDraft.create({ data: { assignmentId, studentUserId: userId, ...data } });
}
export const loadDraft = (assignmentId: string, userId: string) =>
  prisma.assignmentDraft.findUnique({
    where: { assignmentId_studentUserId: { assignmentId, studentUserId: userId } },
  });
export const discardDraft = async (assignmentId: string, userId: string) => {
  await prisma.assignmentDraft.deleteMany({ where: { assignmentId, studentUserId: userId } });
  return { ok: true };
};
