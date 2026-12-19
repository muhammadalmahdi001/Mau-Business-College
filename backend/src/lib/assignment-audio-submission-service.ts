// A33 ASN014 — audio submissions: a recorded audio is attached to the student's hand-in after format, size, length and ownership checks; the assignment must allow it.
import { prisma } from "./prisma.js";
import { assignmentAllowsMedia, mediaProblem } from "./a33-assignment-rules.js";
import { audit, enrolledInAssignment, fail } from "./a33-kit.js";

export async function attachAudioToSubmission(
  input: {
    assignmentId: string;
    mediaAssetId: string;
    durationSeconds: number;
    transcript?: string | null;
  },
  userId: string,
) {
  const a = await prisma.assignment.findUnique({ where: { id: input.assignmentId } });
  if (!a || a.status !== "PUBLISHED") return fail(404, "Assignment not found.");
  await enrolledInAssignment(userId, a.courseId);
  if (!assignmentAllowsMedia("audio", a)) fail(409, "This assignment does not accept audio.");
  const asset = await prisma.mediaAsset.findUnique({
    where: { id: input.mediaAssetId },
    select: { kind: true, mimeType: true, sizeBytes: true, ownerUserId: true },
  });
  const bad = mediaProblem("audio", asset, userId, input.durationSeconds);
  if (bad) fail(400, bad);
  const sub = await prisma.submission.findFirst({
    where: { assignmentId: a.id, studentUserId: userId },
    orderBy: { submittedAt: "desc" },
  });
  if (!sub) return fail(409, "Save a draft or hand in first, then attach the audio.");
  if (sub.gradedAt && !sub.resubmitUntil) fail(409, "This work is already marked.");
  if ((await prisma.submissionMedia.count({ where: { submissionId: sub.id, kind: "audio" } })) >= 3)
    fail(409, "At most 3 audio files per submission.");
  const row = await prisma.submissionMedia.create({
    data: {
      submissionId: sub.id,
      kind: "audio",
      mediaAssetId: input.mediaAssetId,
      mimeType: asset!.mimeType,
      durationSeconds: Math.round(input.durationSeconds),
      sizeBytes: asset!.sizeBytes,
      transcript: input.transcript?.trim().slice(0, 20000) || null,
    },
  });
  await prisma.submission.update({
    where: { id: sub.id },
    data: { fileAssetIds: { set: [...new Set([...sub.fileAssetIds, input.mediaAssetId])] } },
  });
  await audit(userId, "ASSIGNMENT_AUDIO_ATTACHED", "SubmissionMedia", row.id);
  return row;
}
export async function listAudioForSubmission(
  submissionId: string,
  viewer: { id: string; role: string },
) {
  const s = await prisma.submission.findUnique({
    where: { id: submissionId },
    select: { studentUserId: true },
  });
  if (!s) return fail(404, "Submission not found.");
  if (viewer.role === "STUDENT" && s.studentUserId !== viewer.id)
    fail(403, "This is not your submission.");
  return prisma.submissionMedia.findMany({
    where: { submissionId, kind: "audio" },
    orderBy: { createdAt: "asc" },
  });
}
