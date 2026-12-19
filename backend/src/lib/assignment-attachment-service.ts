// A33 ASN007 — brief documents and links attached to an assignment (files come from the existing upload endpoint; this service attaches them).
import { prisma } from "./prisma.js";
import { attachmentProblem } from "./a33-assignment-rules.js";
import { audit, fail, teachingAssignment } from "./a33-kit.js";

export async function addAttachment(
  assignmentId: string,
  input: { kind: string; name: string; ref: string },
  actor: { id: string; role: string },
) {
  await teachingAssignment(actor, assignmentId);
  let sizeBytes: number | null = null;
  if (input.kind === "file") {
    const m = await prisma.mediaAsset.findUnique({
      where: { id: input.ref },
      select: { ownerUserId: true, sizeBytes: true },
    });
    if (!m) return fail(404, "That uploaded file was not found.");
    if (
      m.ownerUserId !== actor.id &&
      !["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"].includes(actor.role)
    )
      fail(403, "You can only attach files you uploaded.");
    sizeBytes = m.sizeBytes;
  }
  const bad = attachmentProblem(
    { ...input, sizeBytes },
    await prisma.assignmentAttachment.count({ where: { assignmentId } }),
  );
  if (bad) fail(400, bad);
  const row = await prisma.assignmentAttachment.create({
    data: {
      assignmentId,
      kind: input.kind,
      name: input.name.trim(),
      ref: input.ref.trim(),
      sizeBytes,
      uploadedById: actor.id,
    },
  });
  await audit(actor.id, "ASSIGNMENT_ATTACHMENT_ADDED", "AssignmentAttachment", row.id);
  return row;
}
export async function removeAttachment(id: string, actor: { id: string; role: string }) {
  const r = await prisma.assignmentAttachment.findUnique({ where: { id } });
  if (!r) return fail(404, "Attachment not found.");
  await teachingAssignment(actor, r.assignmentId);
  await prisma.assignmentAttachment.delete({ where: { id } });
  await audit(actor.id, "ASSIGNMENT_ATTACHMENT_REMOVED", "AssignmentAttachment", id);
  return { ok: true };
}
export async function listAttachments(assignmentId: string, viewer?: { id: string; role: string }) {
  const a = await prisma.assignment.findUnique({
    where: { id: assignmentId },
    select: { status: true },
  });
  if (!a) return fail(404, "Assignment not found.");
  if (viewer?.role === "STUDENT" && a.status !== "PUBLISHED") fail(404, "Assignment not found.");
  return prisma.assignmentAttachment.findMany({
    where: { assignmentId },
    orderBy: { createdAt: "asc" },
  });
}
