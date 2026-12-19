// A15 (SEC041, SEC042, PRV014) — database side of data-subject requests.
//  * closeRequest: a conditional update, so two officers closing the same request cannot both succeed,
//  * applyCorrection: changes one allow-listed field for the requester, records old and new value in the audit trail,
//    and tells the requester.
import { prisma } from "./prisma.js";
import { canApplyCorrection, canTransition, validateCorrection } from "./data-subject-rules.js";

export type ServiceResult<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; status: number; message: string; code: string };
const fail = (status: number, message: string, code: string): ServiceResult<never> => ({
  ok: false,
  status,
  message,
  code,
});

export async function transitionRequest(
  requestId: string,
  officerId: string,
  to: "in_progress" | "completed" | "rejected",
  note?: string,
): Promise<ServiceResult<{ id: string; status: string }>> {
  const existing = await prisma.dataRequest.findUnique({ where: { id: requestId } });
  if (!existing) return fail(404, "Request not found.", "NOT_FOUND");
  if (!canTransition(existing.status, to))
    return fail(
      409,
      existing.status === to
        ? `This request is already ${to.replace("_", " ")}.`
        : "This request is already closed.",
      "CONFLICT",
    );
  const closing = to !== "in_progress";
  // Conditional on the status we just read: a concurrent officer's change makes count 0 instead of being overwritten.
  const claimed = await prisma.dataRequest.updateMany({
    where: { id: existing.id, status: existing.status },
    data: {
      status: to,
      handledById: officerId,
      resolutionNote: note ?? existing.resolutionNote,
      completedAt: closing ? new Date() : null,
    },
  });
  if (claimed.count !== 1)
    return fail(409, "Someone else just updated this request. Reload and check.", "CONFLICT");
  await prisma.auditLog.create({
    data: {
      userId: officerId,
      action: "DATA_REQUEST_UPDATED",
      entityType: "DataRequest",
      entityId: existing.id,
      metadata: { type: existing.type, from: existing.status, to },
    },
  });
  if (closing)
    await prisma.notification.create({
      data: {
        userId: existing.userId,
        channel: "in_app",
        title: `Your data request was ${to}`,
        body: note ?? "",
        sentAt: new Date(),
      },
    });
  return { ok: true, data: { id: existing.id, status: to } };
}

export async function applyCorrection(
  requestId: string,
  officerId: string,
  field: unknown,
  value: unknown,
): Promise<ServiceResult<{ field: string; before: string | null; after: string }>> {
  const v = validateCorrection(field, value);
  if (!v.ok) return fail(400, v.message, "BAD_REQUEST");
  const req = await prisma.dataRequest.findUnique({ where: { id: requestId } });
  if (!req) return fail(404, "Request not found.", "NOT_FOUND");
  if (!canApplyCorrection(req.type, req.status))
    return fail(409, "Corrections can only be applied to an open correction request.", "CONFLICT");

  let before: string | null = null;
  if (v.field.model === "User") {
    const u = await prisma.user.findUnique({ where: { id: req.userId }, select: { phone: true } });
    if (!u) return fail(404, "The requester's account no longer exists.", "NOT_FOUND");
    before = u.phone ?? null;
    await prisma.user.update({ where: { id: req.userId }, data: { phone: v.value } });
  } else {
    const s = await prisma.student.findUnique({ where: { userId: req.userId } });
    if (!s)
      return fail(
        404,
        "The requester has no student record, so there is nothing to correct there.",
        "NOT_FOUND",
      );
    before =
      ((s as unknown as Record<string, unknown>)[v.field.key] as string | null | undefined) ?? null;
    await prisma.student.update({
      where: { id: s.id },
      data: { [v.field.key]: v.value } as {
        fullName?: string;
        emergencyContactName?: string;
        emergencyContactPhone?: string;
      },
    });
  }
  await prisma.auditLog.create({
    data: {
      userId: officerId,
      action: "DATA_CORRECTION_APPLIED",
      entityType: "DataRequest",
      entityId: req.id,
      metadata: { field: v.field.key, before, after: v.value, subjectUserId: req.userId },
    },
  });
  await prisma.notification.create({
    data: {
      userId: req.userId,
      channel: "in_app",
      title: "Your record was corrected",
      body: `${v.field.label} was updated at your request.`,
      sentAt: new Date(),
    },
  });
  return { ok: true, data: { field: v.field.key, before, after: v.value } };
}
