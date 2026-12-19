// A42 ACC017 — alternative assessment formats. A learner or staff member asks for an oral, recorded, practical, portfolio, written, extended-deadline or split-sitting format because of a stated barrier; the registry or counselling office decides; the trainer sees the approved format but never the reason.
import { prisma } from "./prisma.js";
import { altFormatProblem, ACCOMMODATION_VIEWERS, redactAccommodation } from "./a42-acc-rules.js";
import { fail, audit, notify, mustBeRole, type Actor } from "./a42-kit.js";
import { logAccess } from "./accommodation-confidentiality-service.js";
export async function request(
  actor: Actor,
  assessmentId: string,
  i: { format: string; barrier: string; reason: string; studentUserId?: string },
) {
  const bad = altFormatProblem(i);
  if (bad) return fail(400, bad);
  const subject =
    i.studentUserId && ACCOMMODATION_VIEWERS.includes(actor.role as never)
      ? i.studentUserId
      : actor.id;
  if (!(await prisma.assessment.findUnique({ where: { id: assessmentId }, select: { id: true } })))
    return fail(404, "Assessment not found.");
  if (
    await prisma.a11yAssessmentAlternative.findFirst({
      where: { assessmentId, studentUserId: subject, status: "requested" },
    })
  )
    return fail(409, "A request for this assessment is already waiting for a decision.");
  const row = await prisma.a11yAssessmentAlternative.create({
    data: {
      assessmentId,
      studentUserId: subject,
      format: i.format,
      barrier: i.barrier,
      reason: i.reason.trim().slice(0, 1000),
    },
  });
  await audit(actor.id, "a11y.altformat.request", "Assessment", assessmentId, { format: i.format });
  return redactAccommodation(actor.role, subject === actor.id, row as Record<string, unknown>);
}
export async function decide(
  actor: Actor,
  id: string,
  status: "approved" | "declined",
  note?: string,
) {
  mustBeRole(
    actor,
    ACCOMMODATION_VIEWERS,
    "Decisions are made by the registry or counselling office.",
  );
  if (status === "declined" && (note ?? "").trim().length < 10)
    return fail(400, "Say why it was declined (10+ characters).");
  const row = await prisma.a11yAssessmentAlternative.findUnique({ where: { id } });
  if (!row) return fail(404, "Request not found.");
  if (row.status !== "requested") return fail(409, "That request has already been decided.");
  const u = await prisma.a11yAssessmentAlternative.update({
    where: { id },
    data: {
      status,
      decidedById: actor.id,
      decisionNote: note?.trim() || null,
      decidedAt: new Date(),
    },
  });
  await audit(actor.id, `a11y.altformat.${status}`, "Assessment", row.assessmentId, {
    studentUserId: row.studentUserId,
  });
  await notify(
    row.studentUserId,
    "Assessment format",
    `Your request for a ${row.format.replace(/_/g, " ")} format was ${status}.`,
  );
  return u;
}
export async function forAssessment(actor: Actor, assessmentId: string) {
  const rows = await prisma.a11yAssessmentAlternative.findMany({
    where: { assessmentId, status: actor.role === "STUDENT" ? undefined : "approved" },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const mineOnly =
    actor.role === "STUDENT" ? rows.filter((r) => r.studentUserId === actor.id) : rows;
  if (actor.role !== "STUDENT")
    await logAccess(
      actor,
      mineOnly.map((r) => r.studentUserId),
      "alternative format list",
      ["format"],
    );
  return mineOnly.map((r) =>
    redactAccommodation(actor.role, r.studentUserId === actor.id, r as Record<string, unknown>),
  );
}
export const pending = async (actor: Actor) => {
  mustBeRole(actor, ACCOMMODATION_VIEWERS, "Not allowed.");
  const rows = await prisma.a11yAssessmentAlternative.findMany({
    where: { status: "requested" },
    orderBy: { createdAt: "asc" },
    take: 200,
  });
  await logAccess(
    actor,
    rows.map((r) => r.studentUserId),
    "decision queue",
    ["barrier", "reason"],
  );
  return rows;
};
