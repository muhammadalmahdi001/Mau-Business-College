// A33 CBA015 — evidence resubmission: a rejected item goes back to pending with new files/link and a note; every attempt is kept; at most three attempts.
import { prisma } from "./prisma.js";
import { resubmissionProblem } from "./a33-cba-rules.js";
import { audit, evidenceOf, fail, notify } from "./a33-kit.js";

export async function resubmitEvidence(
  evidenceId: string,
  input: { description: string; fileAssetIds?: string[]; evidenceUrl?: string | null },
  userId: string,
) {
  const e = await evidenceOf(evidenceId);
  if (e.student.userId !== userId) fail(403, "This is not your evidence.");
  const attempts = await prisma.evidenceResubmission.count({ where: { evidenceId } });
  const files = [...new Set(input.fileAssetIds ?? [])];
  const bad = resubmissionProblem({
    status: e.status,
    attemptsSoFar: attempts,
    description: input.description,
    fileCount: files.length,
    url: input.evidenceUrl ?? null,
  });
  if (bad) fail(409, bad);
  if (files.length) {
    const owned = await prisma.mediaAsset.count({
      where: { id: { in: files }, ownerUserId: userId },
    });
    if (owned !== files.length) fail(400, "You can only attach files you uploaded.");
  }
  const [, row] = await prisma.$transaction([
    prisma.competencyEvidence.update({
      where: { id: evidenceId },
      data: {
        status: "pending",
        description: input.description.trim(),
        fileAssetIds: files,
        evidenceUrl: input.evidenceUrl ?? null,
        reviewedAt: null,
        reviewedById: null,
        submittedAt: new Date(),
      },
    }),
    prisma.evidenceResubmission.create({
      data: {
        evidenceId,
        attemptNo: attempts + 2,
        previousNote: e.reviewNote,
        description: input.description.trim(),
        fileAssetIds: files as unknown as object,
        resubmittedById: userId,
      },
    }),
  ]);
  if (e.reviewedById)
    await notify(
      e.reviewedById,
      "Evidence resubmitted",
      `A candidate resubmitted evidence you rejected (attempt ${attempts + 2}).`,
    );
  await audit(userId, "EVIDENCE_RESUBMITTED", "CompetencyEvidence", evidenceId, {
    attempt: attempts + 2,
  });
  return row;
}
export const resubmissionHistory = (evidenceId: string) =>
  prisma.evidenceResubmission.findMany({ where: { evidenceId }, orderBy: { attemptNo: "asc" } });
