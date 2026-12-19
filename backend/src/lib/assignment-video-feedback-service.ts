// A33 ASN042 — video feedback: the marker records spoken/recorded feedback attached to a submission; the student gets it once their grade is visible, through the existing feedback file link.
import { prisma } from "./prisma.js";
import { mediaProblem } from "./a33-assignment-rules.js";
import { audit, fail, notify, submissionWithAssignment, teachingAssignment } from "./a33-kit.js";

export async function addVideoFeedback(
  submissionId: string,
  input: { mediaAssetId: string; durationSeconds: number; note?: string | null },
  actor: { id: string; role: string },
) {
  const s = await submissionWithAssignment(submissionId);
  await teachingAssignment(actor, s.assignment.id);
  const asset = await prisma.mediaAsset.findUnique({
    where: { id: input.mediaAssetId },
    select: { kind: true, mimeType: true, sizeBytes: true, ownerUserId: true },
  });
  const bad = mediaProblem("video", asset, actor.id, input.durationSeconds);
  if (bad) fail(400, bad);
  if ((await prisma.assignmentMediaFeedback.count({ where: { submissionId, kind: "video" } })) >= 3)
    fail(409, "At most 3 video messages per submission.");
  const row = await prisma.assignmentMediaFeedback.create({
    data: {
      submissionId,
      kind: "video",
      mediaAssetId: input.mediaAssetId,
      durationSeconds: Math.round(input.durationSeconds),
      note: input.note?.trim().slice(0, 500) || null,
      authorId: actor.id,
    },
  });
  await prisma.submission.update({
    where: { id: submissionId },
    data: { feedbackAssetIds: { set: [...new Set([...s.feedbackAssetIds, input.mediaAssetId])] } },
  });
  if (s.gradedAt && !(s.assignment.holdGrades && !s.assignment.gradesReleasedAt))
    await notify(
      s.studentUserId,
      "New video feedback",
      `${s.assignment.title}: your marker left video feedback.`,
    );
  await audit(actor.id, "ASSIGNMENT_VIDEO_FEEDBACK", "AssignmentMediaFeedback", row.id);
  return row;
}
export async function listVideoFeedback(
  submissionId: string,
  viewer: { id: string; role: string },
) {
  const s = await submissionWithAssignment(submissionId);
  if (viewer.role === "STUDENT") {
    if (s.studentUserId !== viewer.id) fail(403, "This is not your submission.");
    if (!s.gradedAt || (s.assignment.holdGrades && !s.assignment.gradesReleasedAt)) return [];
  }
  return prisma.assignmentMediaFeedback.findMany({
    where: { submissionId, kind: "video" },
    orderBy: { createdAt: "asc" },
  });
}
