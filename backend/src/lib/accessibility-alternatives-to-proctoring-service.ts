// A46 INT028 — accessibility alternatives to proctoring: a learner who cannot be proctored (disability, health, religion, equipment, connectivity, privacy) asks for an alternative; the examination office approves a named arrangement (in-person invigilation, invigilator with extra time, oral viva, assistive technology without recording, adapted room, offline paper) or refuses with a reason. An approved arrangement lifts the proctoring and consent requirements for that learner, and extra time is recorded as an exam accommodation.
import { prisma } from "./prisma.js";
import { fail, audit, notify, mustBeRole, mustOpenCourse, type Actor } from "./a44-kit.js";
import {
  altRequestProblem,
  altDecisionProblem,
  altExtraMinutes,
  altNeedsRoom,
  ALT_KINDS,
} from "./a46-int-rules.js";

const OFFICE = ["SUPER_ADMIN", "EXAMINATION_OFFICER", "REGISTRAR"] as const;
export const kinds = () => ALT_KINDS;
export async function request(
  actor: Actor,
  assessmentId: string,
  i: { reason: string; kind?: string },
) {
  const bad = altRequestProblem(i);
  if (bad) return fail(400, bad);
  const a = await prisma.assessment.findUnique({
    where: { id: assessmentId },
    select: { courseId: true, title: true },
  });
  if (!a) return fail(404, "Assessment not found.");
  await mustOpenCourse(actor, a.courseId);
  const open = await prisma.a46ProctorAlt.findFirst({
    where: { assessmentId, userId: actor.id, status: { in: ["requested", "approved"] } },
  });
  if (open)
    return fail(
      409,
      open.status === "approved"
        ? "You already have an approved arrangement."
        : "You already have a request waiting.",
    );
  const row = await prisma.a46ProctorAlt.create({
    data: {
      assessmentId,
      userId: actor.id,
      kind: i.kind ?? "unspecified",
      reason: i.reason.trim(),
    },
  });
  await audit(actor.id, "proctor.alt.request", "A46ProctorAlt", row.id, { assessmentId });
  return {
    id: row.id,
    status: "requested",
    message:
      "Your request has gone to the examination office. Ask early; arrangements can take days to organise.",
  };
}
export async function decide(
  actor: Actor,
  id: string,
  i: {
    decision: "approved" | "rejected";
    kind?: string;
    note?: string;
    room?: string;
    extraMinutes?: number;
  },
) {
  mustBeRole(actor, OFFICE, "Only the examination office decides alternative arrangements.");
  const bad = altDecisionProblem(i);
  if (bad) return fail(400, bad);
  const r = await prisma.a46ProctorAlt.findUnique({ where: { id } });
  if (!r) return fail(404, "Request not found.");
  if (r.status !== "requested") return fail(409, "Already decided.");
  if (i.decision === "rejected") {
    const row = await prisma.a46ProctorAlt.update({
      where: { id },
      data: {
        status: "rejected",
        deciderId: actor.id,
        decisionNote: i.note ?? null,
        decidedAt: new Date(),
      },
    });
    await notify(
      r.userId,
      "Alternative arrangement not approved",
      i.note ?? "Please see the examination office.",
    );
    return row;
  }
  const a = await prisma.assessment.findUnique({
    where: { id: r.assessmentId },
    select: { durationMinutes: true },
  });
  const extra = i.extraMinutes ?? altExtraMinutes(i.kind!, a?.durationMinutes ?? 0);
  let accId: string | null = null;
  if (extra > 0) {
    const acc = await prisma.examAccommodation.create({
      data: {
        assessmentId: r.assessmentId,
        studentUserId: r.userId,
        extraTimeMinutes: extra,
        notes: `Alternative to proctoring (${i.kind})`,
        grantedById: actor.id,
      },
    });
    accId = acc.id;
  }
  const row = await prisma.a46ProctorAlt.update({
    where: { id },
    data: {
      status: "approved",
      kind: i.kind!,
      deciderId: actor.id,
      decisionNote: i.note ?? null,
      decidedAt: new Date(),
      accommodationId: accId,
      arrangement: {
        kind: i.kind,
        extraMinutes: extra,
        needsRoom: altNeedsRoom(i.kind!),
        room: i.room ?? null,
      } as never,
    },
  });
  await notify(
    r.userId,
    "Alternative arrangement approved",
    `Your exam will use: ${i.kind!.replace(/_/g, " ")}${extra ? `, with ${extra} extra minutes` : ""}.${i.room ? ` Venue: ${i.room}.` : ""}`,
  );
  await audit(actor.id, "proctor.alt.approve", "A46ProctorAlt", id, { kind: i.kind });
  return row;
}
export async function hasApproved(userId: string, assessmentId: string) {
  return (
    (await prisma.a46ProctorAlt.count({ where: { userId, assessmentId, status: "approved" } })) > 0
  );
}
export async function mine(actor: Actor, assessmentId?: string) {
  return prisma.a46ProctorAlt.findMany({
    where: { userId: actor.id, ...(assessmentId ? { assessmentId } : {}) },
    orderBy: { createdAt: "desc" },
    take: 50,
  });
}
export async function queue(actor: Actor, assessmentId?: string, status = "requested") {
  mustBeRole(actor, OFFICE, "Only the examination office sees these requests.");
  return prisma.a46ProctorAlt.findMany({
    where: { status, ...(assessmentId ? { assessmentId } : {}) },
    orderBy: { createdAt: "asc" },
    take: 300,
  });
}
export async function withdraw(actor: Actor, id: string) {
  const r = await prisma.a46ProctorAlt.findUnique({ where: { id } });
  if (!r || r.userId !== actor.id) return fail(404, "Request not found.");
  if (r.status !== "requested") return fail(409, "Only a waiting request can be withdrawn.");
  return prisma.a46ProctorAlt.update({
    where: { id },
    data: { status: "withdrawn", decidedAt: new Date() },
  });
}
