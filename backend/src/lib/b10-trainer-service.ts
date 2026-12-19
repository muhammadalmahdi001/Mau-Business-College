// B10 — trainer desk. Rows: TRO-015 qualification status, TRO-017 quality-review task inbox, TRO-019 attachment coordination for own learners,
// TRO-021 student-record access history. Everything is bound to the signed-in trainer's own courses and own actions.
import { prisma } from "./prisma.js";
import { audit, fail, type Actor } from "./b9-common.js";
import * as S from "./b10-scope-service.js";

const db = prisma as any;
const DAY = 86400000;

async function me(actor: Actor) {
  const t = await db.trainer.findUnique({ where: { userId: actor.id } });
  if (!t) fail(403, "This account has no trainer record.");
  return t;
}

// ---- TRO-015
type Item = {
  key: string;
  label: string;
  status: "ok" | "due_soon" | "expired" | "missing";
  detail: string;
};
export async function qualification(actor: Actor) {
  const t = await me(actor);
  const now = Date.now();
  const items: Item[] = [];
  if (!t.tvetaLicenceNumber)
    items.push({
      key: "licence",
      label: "TVETA trainer licence",
      status: "missing",
      detail: "No licence number on file.",
    });
  else if (!t.licenceExpiry)
    items.push({
      key: "licence",
      label: "TVETA trainer licence",
      status: "missing",
      detail: `${t.tvetaLicenceNumber}: no expiry date recorded.`,
    });
  else {
    const left = Math.ceil((t.licenceExpiry.getTime() - now) / DAY);
    items.push({
      key: "licence",
      label: "TVETA trainer licence",
      status: left < 0 ? "expired" : left <= 60 ? "due_soon" : "ok",
      detail:
        left < 0
          ? `${t.tvetaLicenceNumber} expired ${Math.ceil((now - t.licenceExpiry.getTime()) / DAY)} days ago.`
          : `${t.tvetaLicenceNumber} expires in ${left} days.`,
    });
  }
  items.push({
    key: "verified",
    label: "Licence verified by the registry",
    status: t.licenceVerified ? "ok" : "missing",
    detail: t.licenceVerified
      ? `Verified${t.licenceVerifiedAt ? " on " + t.licenceVerifiedAt.toISOString().slice(0, 10) : ""}.`
      : "Not yet verified. Ask the registry to check your licence document.",
  });
  const dated = (key: string, label: string, v: Date | null, missing: string): Item => ({
    key,
    label,
    status: v ? "ok" : "missing",
    detail: v ? `Done on ${v.toISOString().slice(0, 10)}.` : missing,
  });
  items.push(
    dated("conduct", "Code of conduct signed", t.codeOfConductSignedAt, "Not signed yet."),
  );
  items.push(
    dated("induction", "Induction completed", t.inductionCompletedAt, "Induction not recorded."),
  );
  items.push(
    dated(
      "background",
      "Background check cleared",
      t.backgroundCheckClearedAt,
      "No clearance on file.",
    ),
  );
  const bad = items.filter((i) => i.status !== "ok");
  const courses = await db.course.count({ where: { trainerId: t.id, archivedAt: null } });
  return {
    name: t.fullName,
    department: t.department ?? "",
    courses,
    good: bad.length === 0,
    summary:
      bad.length === 0
        ? "You are in good standing."
        : `${bad.length} item${bad.length === 1 ? "" : "s"} need${bad.length === 1 ? "s" : ""} attention.`,
    items,
  };
}

// ---- TRO-017
export async function tasks(actor: Actor) {
  await me(actor);
  const rows = await db.qualityReview.findMany({
    where: { assigneeId: actor.id },
    orderBy: [{ dueDate: "asc" }],
  });
  const { canTeachCourse } = await import("./course-access.js");
  const ev = await db.qualityReviewEvidence
    .groupBy({
      by: ["reviewId"],
      where: { reviewId: { in: rows.map((r: any) => r.id) } },
      _count: { _all: true },
    })
    .catch(() => []);
  const nEv = new Map<string, number>(ev.map((x: any) => [x.reviewId, x._count._all]));
  const out = [];
  for (const r of rows) {
    const conflict =
      r.subjectType === "course" && (await canTeachCourse(actor as never, r.subjectId));
    out.push({
      id: r.id,
      title: r.title,
      kind: r.kind,
      subject: r.subjectLabel,
      status: r.status,
      due: r.dueDate,
      overdue:
        !!r.dueDate &&
        r.dueDate.getTime() < Date.now() &&
        !["approved", "rejected", "withdrawn"].includes(r.status),
      conflict,
      evidence: nEv.get(r.id) ?? 0,
      decisionNote: r.decisionNote ?? "",
    });
  }
  return {
    open: out.filter((x) => !["approved", "rejected", "withdrawn"].includes(x.status)).length,
    rows: out,
  };
}

// ---- TRO-021: open a learner's record (only learners on your courses), with a stated purpose, and see your own history
async function myStudentIds(trainerId: string) {
  const courses = await db.course.findMany({
    where: { trainerId, archivedAt: null },
    select: { id: true, title: true },
  });
  const enr = await db.enrollment.findMany({
    where: { courseId: { in: courses.map((c: any) => c.id) } },
    select: { studentId: true, courseId: true },
  });
  return { courses, enr, ids: [...new Set(enr.map((e: any) => e.studentId))] as string[] };
}
export async function myStudents(actor: Actor) {
  const t = await me(actor);
  const m = await myStudentIds(t.id);
  const st = await db.student.findMany({
    where: { id: { in: m.ids } },
    select: { id: true, fullName: true, studentNumber: true },
  });
  const cT = new Map<string, string>(m.courses.map((c: any) => [c.id, c.title]));
  return st
    .map((s: any) => ({
      id: s.id,
      name: s.fullName,
      number: s.studentNumber,
      courses: m.enr.filter((e: any) => e.studentId === s.id).map((e: any) => cT.get(e.courseId)),
    }))
    .sort((a: any, b: any) => a.name.localeCompare(b.name));
}
export async function openRecord(actor: Actor, studentId: string, purpose: string) {
  const t = await me(actor);
  if (purpose.trim().length < 10)
    fail(400, "State why you are opening this record (at least 10 characters).");
  const m = await myStudentIds(t.id);
  if (!m.ids.includes(studentId)) {
    await audit(actor, "b10.record-refused", studentId, { purpose });
    fail(403, "You can only open the records of learners on your own courses.");
  }
  const s = await db.student.findUnique({
    where: { id: studentId },
    select: {
      fullName: true,
      studentNumber: true,
      programmeId: true,
      academicStatus: true,
      intake: true,
    },
  });
  const prog = await db.programme.findUnique({
    where: { id: s.programmeId },
    select: { name: true },
  });
  const mine = m.enr.filter((e: any) => e.studentId === studentId).map((e: any) => e.courseId);
  const att = await db.attendanceRecord.findMany({
    where: { studentId, courseId: { in: mine } },
    select: { present: true },
  });
  await db.b10RecordAccess.create({
    data: { actorId: actor.id, studentId, purpose: purpose.trim() },
  });
  await audit(actor, "b10.record-open", studentId, { purpose });
  return {
    name: s.fullName,
    number: s.studentNumber,
    programme: prog?.name ?? "",
    status: s.academicStatus,
    intake: s.intake,
    courses: m.courses.filter((c: any) => mine.includes(c.id)).map((c: any) => c.title),
    attendancePct: att.length
      ? Math.round((att.filter((a: any) => a.present).length / att.length) * 100)
      : null,
  };
}
export async function accessHistory(actor: Actor) {
  await me(actor);
  const rows = await db.b10RecordAccess.findMany({
    where: { actorId: actor.id },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  const st = await db.student.findMany({
    where: { id: { in: rows.map((r: any) => r.studentId) } },
    select: { id: true, fullName: true, studentNumber: true },
  });
  const sN = new Map<string, any>(st.map((s: any) => [s.id, s]));
  const refused = await db.auditLog.count({
    where: { userId: actor.id, action: "b10.record-refused" },
  });
  return {
    total: rows.length,
    refused,
    rows: rows.map((r: any) => ({
      id: r.id,
      at: r.createdAt,
      student: sN.get(r.studentId)?.fullName ?? "",
      number: sN.get(r.studentId)?.studentNumber ?? "",
      purpose: r.purpose,
    })),
  };
}

// ---- TRO-019: placements of your own learners (visits recorded with the same rules as the programme desk)
async function ownScope(actor: Actor): Promise<S.Scope> {
  const t = await me(actor);
  const m = await myStudentIds(t.id);
  return {
    kind: "programme",
    label: "My learners",
    programmeIds: [],
    programmes: [],
    courseIds: m.courses.map((c: any) => c.id),
    studentIds: m.ids,
    studentUserIds: [],
  };
}
export async function placements(actor: Actor) {
  return S.attachments(await ownScope(actor));
}
export async function logVisit(
  actor: Actor,
  placementId: string,
  b: { visitedOn: string; kind: string; outcome: string; note?: string },
) {
  return S.logVisit(actor, await ownScope(actor), placementId, b);
}
