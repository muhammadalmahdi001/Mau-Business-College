// A18 (ENR005) — requests to enrol that wait for an approver. Approving runs the same enrolStudentInUnit the registrar
// uses, so prerequisites, programme, status, duplicates, audit and Moodle/VBL sync are checked once, in one place.
import { prisma } from "./prisma.js";
import { enrolStudentInUnit, EnrolmentRefused } from "./enrolment-service-db.js";
import {
  cancelProblem,
  decisionProblem,
  mayDecide,
  mayRequestForOthers,
  requestProblem,
} from "./enrolment-approval-rules.js";
import { displayNames } from "./quality-review-service.js";

export class ApprovalError extends Error {
  constructor(
    message: string,
    public status = 400,
    public code?: string,
  ) {
    super(message);
  }
}
type Actor = { id: string; role: string };
const tell = (userId: string | null | undefined, title: string, body: string) =>
  userId
    ? prisma.notification
        .create({
          data: { userId, channel: "in_app", title, body: body.slice(0, 500), sentAt: new Date() },
        })
        .then(() => undefined)
        .catch(() => undefined)
    : Promise.resolve();

export async function requestEnrolment(
  actor: Actor,
  input: {
    studentId?: string;
    studentNumber?: string;
    unitId: string;
    courseId?: string | null;
    semester: string;
    reason?: string;
  },
) {
  let studentId = input.studentId;
  if (actor.role === "STUDENT") {
    const me = await prisma.student.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    if (!me)
      throw new ApprovalError("No student record is linked to your account.", 404, "NO_STUDENT");
    if (studentId && studentId !== me.id)
      throw new ApprovalError("You can only request enrolment for yourself.", 403, "FORBIDDEN");
    studentId = me.id;
  } else {
    if (!mayRequestForOthers(actor.role))
      throw new ApprovalError("Your role cannot request enrolment.", 403, "FORBIDDEN");
    if (!studentId && input.studentNumber)
      studentId = (
        await prisma.student.findUnique({
          where: { studentNumber: input.studentNumber.trim() },
          select: { id: true },
        })
      )?.id;
    if (!studentId)
      throw new ApprovalError("Student not found. Check the student number.", 404, "NO_STUDENT");
  }
  const [student, unit] = await Promise.all([
    prisma.student.findUnique({
      where: { id: studentId },
      select: { id: true, programmeId: true, userId: true },
    }),
    prisma.unit.findUnique({
      where: { id: input.unitId },
      select: { id: true, code: true, programmeId: true },
    }),
  ]);
  if (!student) throw new ApprovalError("Student not found.", 404, "NOT_FOUND");
  if (!unit) throw new ApprovalError("Unit not found.", 404, "NOT_FOUND");
  if (unit.programmeId !== student.programmeId)
    throw new ApprovalError(
      `${unit.code} is not part of this student's programme.`,
      400,
      "PROGRAMME_MISMATCH",
    );
  const already = await prisma.enrollment.count({
    where: {
      studentId: student.id,
      unitId: unit.id,
      semester: input.semester.trim(),
      status: { not: "withdrawn" },
    },
  });
  if (already > 0)
    throw new ApprovalError(
      "This student is already enrolled in that unit for that semester.",
      409,
      "ALREADY_ENROLLED",
    );
  const pending = await prisma.enrolmentRequest.count({
    where: { studentId: student.id, unitId: unit.id, status: "pending" },
  });
  const bad = requestProblem({ semester: input.semester, reason: input.reason }, pending);
  if (bad)
    throw new ApprovalError(
      bad,
      pending > 0 ? 409 : 400,
      pending > 0 ? "PENDING_EXISTS" : "BAD_REQUEST",
    );
  const row = await prisma.enrolmentRequest.create({
    data: {
      studentId: student.id,
      unitId: unit.id,
      courseId: input.courseId ?? null,
      semester: input.semester.trim(),
      requestedById: actor.id,
      source: actor.role === "STUDENT" ? "self" : "staff",
      reason: input.reason?.trim() || null,
    },
  });
  await prisma.auditLog
    .create({
      data: {
        userId: actor.id,
        action: "ENROLMENT_REQUESTED",
        entityType: "EnrolmentRequest",
        entityId: row.id,
        metadata: { unitId: unit.id, semester: row.semester },
      },
    })
    .catch(() => undefined);
  const approvers = await prisma.user.findMany({
    where: { role: "REGISTRAR", isActive: true },
    select: { id: true },
    take: 10,
  });
  for (const a of approvers)
    await tell(a.id, "An enrolment request needs a decision", `${unit.code}, ${row.semester}`);
  return row;
}

export async function listRequests(actor: Actor, status?: string) {
  const mine = actor.role === "STUDENT";
  if (!mine && !mayDecide(actor.role) && !mayRequestForOthers(actor.role))
    throw new ApprovalError("Your role cannot see enrolment requests.", 403, "FORBIDDEN");
  let where: Record<string, unknown> = status ? { status } : {};
  if (mine) {
    const me = await prisma.student.findUnique({
      where: { userId: actor.id },
      select: { id: true },
    });
    where = { ...where, studentId: me?.id ?? "none" };
  }
  const rows = await prisma.enrolmentRequest.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  const [students, units] = await Promise.all([
    prisma.student.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.studentId))] } },
      select: { id: true, studentNumber: true, userId: true },
    }),
    prisma.unit.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.unitId))] } },
      select: { id: true, code: true, title: true },
    }),
  ]);
  const names = await displayNames(students.map((s) => s.userId));
  return rows.map((r) => {
    const s = students.find((x) => x.id === r.studentId);
    const u = units.find((x) => x.id === r.unitId);
    return {
      ...r,
      studentNumber: s?.studentNumber ?? null,
      studentName: s ? (names.get(s.userId) ?? s.studentNumber) : "Unknown",
      unitCode: u?.code ?? null,
      unitTitle: u?.title ?? null,
    };
  });
}

export async function decide(
  actor: Actor,
  id: string,
  decision: "approve" | "reject",
  note?: string,
  overridePrerequisite = false,
) {
  const r = await prisma.enrolmentRequest.findUnique({ where: { id } });
  if (!r) throw new ApprovalError("Request not found.", 404, "NOT_FOUND");
  const bad = decisionProblem(r, actor, decision, note);
  if (bad)
    throw new ApprovalError(
      bad,
      bad.startsWith("Only") ? 403 : bad.startsWith("This request") ? 409 : 400,
      "NOT_ALLOWED",
    );
  const student = await prisma.student.findUnique({
    where: { id: r.studentId },
    select: { userId: true },
  });
  if (decision === "reject") {
    const res = await prisma.enrolmentRequest.updateMany({
      where: { id, status: "pending" },
      data: {
        status: "rejected",
        decidedById: actor.id,
        decidedAt: new Date(),
        decisionNote: note!.trim(),
      },
    });
    if (res.count === 0)
      throw new ApprovalError("Someone else just decided this request.", 409, "CONFLICT");
    await tell(student?.userId, "Your enrolment request was not approved", note!.trim());
    return prisma.enrolmentRequest.findUnique({ where: { id } });
  }
  // Claim the request first so a double click cannot enrol twice; put it back if enrolment is refused.
  const claim = await prisma.enrolmentRequest.updateMany({
    where: { id, status: "pending" },
    data: {
      status: "approved",
      decidedById: actor.id,
      decidedAt: new Date(),
      decisionNote: note?.trim() || null,
    },
  });
  if (claim.count === 0)
    throw new ApprovalError("Someone else just decided this request.", 409, "CONFLICT");
  try {
    const { enrollment } = await enrolStudentInUnit({
      studentId: r.studentId,
      unitId: r.unitId,
      courseId: r.courseId,
      semester: r.semester,
      actorId: actor.id,
      overridePrerequisite,
      source: "approval",
    });
    await prisma.enrolmentRequest.update({ where: { id }, data: { enrollmentId: enrollment.id } });
  } catch (err) {
    await prisma.enrolmentRequest.update({
      where: { id },
      data: { status: "pending", decidedById: null, decidedAt: null, decisionNote: null },
    });
    if (err instanceof EnrolmentRefused) throw new ApprovalError(err.message, err.status, err.code);
    throw err;
  }
  await tell(
    student?.userId,
    "Your enrolment request was approved",
    note?.trim() || "You are now enrolled.",
  );
  return prisma.enrolmentRequest.findUnique({ where: { id } });
}

export async function cancel(actor: Actor, id: string) {
  const r = await prisma.enrolmentRequest.findUnique({ where: { id } });
  if (!r) throw new ApprovalError("Request not found.", 404, "NOT_FOUND");
  const bad = cancelProblem(r, actor);
  if (bad) throw new ApprovalError(bad, bad.startsWith("Only") ? 403 : 409, "NOT_ALLOWED");
  const res = await prisma.enrolmentRequest.updateMany({
    where: { id, status: "pending" },
    data: { status: "cancelled", decidedById: actor.id, decidedAt: new Date() },
  });
  if (res.count === 0) throw new ApprovalError("This request was just decided.", 409, "CONFLICT");
  return prisma.enrolmentRequest.findUnique({ where: { id } });
}
