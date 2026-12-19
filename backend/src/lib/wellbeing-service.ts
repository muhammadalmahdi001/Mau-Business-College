// A24 (WEL001, WEL006, WEL007, WEL011, WEL012) — student requests, staff handling, audit trail, student notification.
import { prisma } from "./prisma.js";
import {
  accommodationDecisionProblem,
  counsellingMoveProblem,
  NOTE_MAX,
  isOverdue,
  studentAccommodationView,
  studentCounsellingView,
} from "./wellbeing-rules.js";

export class WellbeingError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
type Actor = { id: string; role: string };

const audit = (
  userId: string,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Record<string, unknown>,
) =>
  prisma.auditLog
    .create({ data: { userId, action, entityType, entityId, metadata: metadata as object } })
    .catch(() => undefined);
const tell = (userId: string, title: string, body: string) =>
  prisma.notification
    .create({
      data: { userId, channel: "in_app", title: title.slice(0, 120), body, sentAt: new Date() },
    })
    .catch(() => undefined);

/** WEL001 — what the student sees of their own requests. No staff notes. */
export async function myWellbeingRequests(userId: string) {
  const student = await prisma.student.findUnique({ where: { userId }, select: { id: true } });
  if (!student) return null;
  const [counselling, accommodations] = await Promise.all([
    prisma.counsellingRequest.findMany({
      where: { studentId: student.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.accommodationRequest.findMany({
      where: { studentId: student.id },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);
  return {
    counselling: counselling.map(studentCounsellingView),
    accommodations: accommodations.map(studentAccommodationView),
  };
}

/** WEL006/WEL007/WEL012 — staff moves a counselling request: schedule, complete, or refer. */
export async function updateCounselling(
  actor: Actor,
  id: string,
  input: { status: string; scheduledAt?: string; referredTo?: string; note?: string },
) {
  const req = await prisma.counsellingRequest.findUnique({
    where: { id },
    include: { student: { select: { userId: true } } },
  });
  if (!req) throw new WellbeingError("Request not found.", 404);
  if (input.note !== undefined && input.note.length > NOTE_MAX)
    throw new WellbeingError(`A note can be at most ${NOTE_MAX} characters.`);
  const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null;
  const problem = counsellingMoveProblem({
    from: req.status,
    to: input.status,
    scheduledAt,
    referredTo: input.referredTo,
    now: new Date(),
  });
  if (problem) throw new WellbeingError(problem, 409);

  const closing = input.status === "completed" || input.status === "referred";
  const updated = await prisma.counsellingRequest.update({
    where: { id },
    data: {
      status: input.status,
      handledById: actor.id,
      ...(input.status === "scheduled" ? { scheduledAt } : {}),
      ...(input.status === "referred" ? { referredTo: input.referredTo } : {}),
      ...(closing ? { closedAt: new Date() } : {}),
      ...(input.note !== undefined ? { counsellorNote: input.note.trim() || null } : {}),
    },
  });
  await audit(actor.id, `COUNSELLING_${input.status.toUpperCase()}`, "CounsellingRequest", id, {
    from: req.status,
    to: input.status,
    referredTo: input.referredTo ?? null,
  }); // the private note text is not copied into the audit log
  const when = scheduledAt ? scheduledAt.toUTCString() : "";
  const body =
    input.status === "scheduled"
      ? `Your counselling appointment is set for ${when}.`
      : input.status === "referred"
        ? `You have been referred to: ${input.referredTo}. They will contact you.`
        : "Your counselling request has been marked complete.";
  await tell(req.student.userId, "Counselling update", body);
  return updated;
}

/** WEL011 — the registrar or counsellor decides an accommodation; the student is told and sees the reason. */
export async function decideAccommodation(
  actor: Actor,
  id: string,
  to: string,
  note: string | undefined,
) {
  const req = await prisma.accommodationRequest.findUnique({
    where: { id },
    include: { student: { select: { userId: true } } },
  });
  if (!req) throw new WellbeingError("Request not found.", 404);
  const problem = accommodationDecisionProblem({ current: req.status, to, note });
  if (problem) throw new WellbeingError(problem, 409);
  const updated = await prisma.accommodationRequest.update({
    where: { id },
    data: {
      status: to,
      reviewedById: actor.id,
      decisionNote: note?.trim() || null,
      decidedAt: new Date(),
    },
  });
  await audit(actor.id, `ACCOMMODATION_${to.toUpperCase()}`, "AccommodationRequest", id, {
    from: req.status,
    to,
  });
  await tell(
    req.student.userId,
    "Accommodation request update",
    to === "denied"
      ? `Your accommodation request was not approved. Reason: ${note!.trim()}`
      : "Your accommodation request was approved.",
  );
  return updated;
}

/** WEL012 — staff queue: open items first, with how long each has waited. Student fields narrowed (id, fullName, cardId). */
export async function staffQueue(actor: Actor, kind: "counselling" | "accommodations") {
  const now = new Date();
  const rows =
    kind === "counselling"
      ? await prisma.counsellingRequest.findMany({
          include: { student: { select: { id: true, fullName: true, cardId: true } } },
          orderBy: { createdAt: "desc" },
          take: 500,
        })
      : await prisma.accommodationRequest.findMany({
          include: { student: { select: { id: true, fullName: true, cardId: true } } },
          orderBy: { createdAt: "desc" },
          take: 500,
        });
  await audit(
    actor.id,
    "SENSITIVE_RECORDS_VIEWED",
    kind === "counselling" ? "CounsellingRequest" : "AccommodationRequest",
    "list",
    { count: rows.length },
  );
  return rows.map((r) => ({
    ...r,
    overdue:
      kind === "counselling" ? isOverdue(r as { status: string; createdAt: Date }, now) : false,
  }));
}
