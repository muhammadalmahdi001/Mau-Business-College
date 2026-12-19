// A43 MOB006 — mobile assignment submission: a phone-friendly submit (text and/or an uploaded file) that is idempotent (a retry after a dropped connection never creates a second submission), checks the deadline and keeps a draft.
import { prisma } from "./prisma.js";
import { mustStudent } from "./a43-mob-core.js";
import { mustSeeCourse } from "./a43-mob-access.js";
import { fail, sha, type Actor } from "./a43-kit.js";
export async function view(actor: Actor, assignmentId: string, now = new Date()) {
  await mustStudent(actor);
  const a = await prisma.assignment.findUnique({ where: { id: assignmentId } });
  if (!a || a.status !== "PUBLISHED") return fail(404, "Assignment not found.");
  await mustSeeCourse(actor, a.courseId);
  const sub = await prisma.submission.findFirst({
    where: { assignmentId, studentUserId: actor.id },
    orderBy: { submittedAt: "desc" },
  });
  const draft = await prisma.a43SyncOp.findFirst({
    where: { userId: actor.id, kind: "assignment_draft", entityId: assignmentId },
    orderBy: { createdAt: "desc" },
  });
  return {
    id: a.id,
    title: a.title,
    dueAt: a.dueAt,
    late: now > a.dueAt,
    hoursLeft: Math.round((a.dueAt.getTime() - now.getTime()) / 3_600_000),
    submitted: !!sub,
    submittedAt: sub?.submittedAt ?? null,
    draft: (draft?.payload as { text?: string } | undefined)?.text ?? null,
  };
}
export async function submit(
  actor: Actor,
  assignmentId: string,
  input: { clientKey: string; text?: string; assetId?: string },
  now = new Date(),
) {
  await mustStudent(actor);
  const a = await prisma.assignment.findUnique({ where: { id: assignmentId } });
  if (!a || a.status !== "PUBLISHED") return fail(404, "Assignment not found.");
  await mustSeeCourse(actor, a.courseId);
  const text = input.text?.trim() ?? "";
  if (!text && !input.assetId) fail(400, "Add some text or a file.");
  if (input.assetId) {
    const asset = await prisma.mediaAsset.findUnique({
      where: { id: input.assetId },
      select: { ownerUserId: true },
    });
    if (!asset || asset.ownerUserId !== actor.id) fail(403, "That file is not yours.");
  }
  const key = sha(`${actor.id}:${assignmentId}:${input.clientKey}`);
  const seen = await prisma.a43SyncOp.findUnique({
    where: { userId_opId: { userId: actor.id, opId: key } },
  });
  if (seen)
    return {
      duplicate: true,
      submissionId: (seen.payload as { submissionId?: string }).submissionId ?? null,
    };
  const sub = await prisma.submission.create({
    data: {
      assignmentId,
      studentUserId: actor.id,
      textAnswer: text || null,
      fileUrl: input.assetId ? `/api/media/${input.assetId}/url` : null,
      submittedAt: now,
    },
  });
  await prisma.a43SyncOp.create({
    data: {
      userId: actor.id,
      deviceId: "mobile",
      opId: key,
      kind: "assignment_draft",
      entityId: assignmentId,
      payload: { submissionId: sub.id } as never,
      clientAt: now,
      status: "applied",
    },
  });
  return { duplicate: false, submissionId: sub.id, late: now > a.dueAt };
}
export async function saveDraft(
  actor: Actor,
  assignmentId: string,
  text: string,
  now = new Date(),
) {
  await mustStudent(actor);
  await prisma.a43SyncOp.create({
    data: {
      userId: actor.id,
      deviceId: "mobile",
      opId: `draft-${assignmentId}-${now.getTime()}`,
      kind: "assignment_draft",
      entityId: assignmentId,
      payload: { text: text.slice(0, 20000) } as never,
      clientAt: now,
      status: "applied",
    },
  });
  return { saved: true };
}
