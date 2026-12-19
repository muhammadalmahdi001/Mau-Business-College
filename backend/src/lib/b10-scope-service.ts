// B10 — department-head and programme-coordinator desks: every view is limited to a scope (a department's programmes, or the programmes
// a coordinator is assigned to). Rows: HOD-004/007/010/014/015/016, PCO-004/006/008/009/010.
import { prisma } from "./prisma.js";
import { audit, fail, notify, personMap, type Actor } from "./b9-common.js";

const db = prisma as any;
export const OFFICE_ROLES = ["SUPER_ADMIN", "PRINCIPAL", "REGISTRAR", "DEPUTY_PRINCIPAL"] as const;
const isOffice = (role: string) => (OFFICE_ROLES as readonly string[]).includes(role);

export type Scope = {
  kind: "department" | "programme";
  label: string;
  programmeIds: string[];
  programmes: { id: string; name: string }[];
  courseIds: string[];
  studentIds: string[];
  studentUserIds: string[];
};

async function build(
  kind: Scope["kind"],
  label: string,
  programmes: { id: string; name: string }[],
): Promise<Scope> {
  const programmeIds = programmes.map((x) => x.id);
  const units = await db.unit.findMany({
    where: { programmeId: { in: programmeIds } },
    select: { id: true },
  });
  const courses = await db.course.findMany({
    where: { unitId: { in: units.map((u: any) => u.id) } },
    select: { id: true },
  });
  const students = await db.student.findMany({
    where: { programmeId: { in: programmeIds } },
    select: { id: true, userId: true },
  });
  return {
    kind,
    label,
    programmes,
    programmeIds,
    courseIds: courses.map((c: any) => c.id),
    studentIds: students.map((s: any) => s.id),
    studentUserIds: students.map((s: any) => s.userId),
  };
}

/** Department scope. A head is always bound to their own department; office roles must name one. */
export async function departmentScope(actor: Actor, named?: string): Promise<Scope> {
  let name = "";
  if (actor.role === "DEPARTMENT_HEAD") {
    const s = await db.staffProfile.findUnique({
      where: { userId: actor.id },
      select: { department: true },
    });
    name = (s?.department ?? "").trim();
    if (!name)
      fail(
        409,
        "Your staff profile has no department, so there is nothing to show. Ask HR to set it.",
      );
  } else if (isOffice(actor.role)) {
    name = (named ?? "").trim();
    if (!name) fail(400, "Choose a department.");
  } else fail(403, "This desk is for heads of department.");
  const dep = await db.department.findFirst({
    where: { name: { equals: name, mode: "insensitive" } },
  });
  if (!dep) fail(409, `Department "${name}" is not set up in the department list yet.`);
  const progs = await db.programme.findMany({
    where: { departmentId: dep.id },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  return build("department", dep.name, progs);
}

/** A head is fixed to their own department; office roles get the list to choose from. */
export async function departmentChoice(actor: Actor) {
  if (actor.role === "DEPARTMENT_HEAD")
    return { fixed: true, names: [(await departmentScope(actor)).label] };
  return {
    fixed: false,
    names: (await db.department.findMany({ select: { name: true }, orderBy: { name: "asc" } })).map(
      (d: any) => d.name,
    ),
  };
}

/** Programme scope. A coordinator sees only assigned programmes (and may narrow to one); office roles may name any. */
export async function programmeScope(actor: Actor, programmeId?: string): Promise<Scope> {
  let allowed: string[];
  if (actor.role === "PROGRAMME_COORDINATOR") {
    allowed = (await db.b10ProgrammeCoordinator.findMany({ where: { userId: actor.id } })).map(
      (a: any) => a.programmeId,
    );
    if (!allowed.length)
      fail(409, "You have not been assigned any programmes yet. The registrar can assign them.");
    if (programmeId && !allowed.includes(programmeId))
      fail(403, "That programme is not one of yours.");
  } else if (isOffice(actor.role)) {
    allowed = (await db.programme.findMany({ select: { id: true } })).map((x: any) => x.id);
    if (!programmeId) fail(400, "Choose a programme.");
  } else fail(403, "This desk is for programme coordinators.");
  const ids = programmeId ? [programmeId] : allowed;
  const progs = await db.programme.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });
  if (!progs.length) fail(404, "Programme not found.");
  return build("programme", progs.map((x: any) => x.name).join(", "), progs);
}

export async function myProgrammes(actor: Actor) {
  if (actor.role === "PROGRAMME_COORDINATOR") {
    const a = await db.b10ProgrammeCoordinator.findMany({ where: { userId: actor.id } });
    return db.programme.findMany({
      where: { id: { in: a.map((x: any) => x.programmeId) } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    });
  }
  if (isOffice(actor.role))
    return db.programme.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  fail(403, "Not available for your role.");
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const mins = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
};
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

async function courseRows(scope: Scope) {
  const courses = await db.course.findMany({
    where: { id: { in: scope.courseIds }, archivedAt: null },
    select: {
      id: true,
      title: true,
      deliveryMode: true,
      trainerId: true,
      unitId: true,
      startDate: true,
      endDate: true,
      publishedAt: true,
    },
  });
  const units = await db.unit.findMany({
    where: { id: { in: courses.map((c: any) => c.unitId) } },
    select: { id: true, code: true, programmeId: true },
  });
  const trainers = await db.trainer.findMany({
    where: { id: { in: courses.map((c: any) => c.trainerId).filter(Boolean) } },
    select: { id: true, fullName: true },
  });
  return {
    courses,
    unitOf: new Map<string, any>(units.map((u: any) => [u.id, u])),
    trainerOf: new Map<string, string>(trainers.map((t: any) => [t.id, t.fullName])),
  };
}

// ---- HOD-004: delivery monitoring
export async function delivery(scope: Scope) {
  const { courses, unitOf, trainerOf } = await courseRows(scope);
  const progName = new Map(scope.programmes.map((x) => [x.id, x.name]));
  const rows = [];
  for (const c of courses) {
    const [enrolled, tt, att] = await Promise.all([
      db.enrollment.count({ where: { courseId: c.id } }),
      db.timetableEntry.count({ where: { courseId: c.id } }),
      db.attendanceRecord.findMany({
        where: { courseId: c.id },
        select: { sessionDate: true, present: true },
      }),
    ]);
    const sessions = new Set(att.map((a: any) => a.sessionDate.toISOString().slice(0, 10)));
    const last = att.reduce(
      (m: Date | null, a: any) => (!m || a.sessionDate > m ? a.sessionDate : m),
      null,
    );
    const u = unitOf.get(c.unitId);
    const issues: string[] = [];
    if (!c.trainerId) issues.push("No trainer assigned");
    if (!tt) issues.push("Not on the timetable");
    if (c.publishedAt && enrolled > 0 && !att.length) issues.push("No attendance recorded yet");
    if (last && Date.now() - last.getTime() > 21 * 86400000)
      issues.push("No session in the last 3 weeks");
    rows.push({
      courseId: c.id,
      course: c.title,
      unit: u?.code ?? "",
      programme: progName.get(u?.programmeId) ?? "",
      mode: c.deliveryMode ?? "not set",
      trainer: c.trainerId ? (trainerOf.get(c.trainerId) ?? "Unknown") : "",
      enrolled,
      timetableSlots: tt,
      sessionsHeld: sessions.size,
      attendancePct: pct(att.filter((a: any) => a.present).length, att.length),
      lastSession: last,
      issues,
    });
  }
  const byMode: Record<string, number> = {};
  rows.forEach((r) => {
    byMode[r.mode] = (byMode[r.mode] ?? 0) + 1;
  });
  return {
    scope: scope.label,
    programmes: scope.programmes,
    byMode,
    flagged: rows.filter((r) => r.issues.length).length,
    rows,
  };
}

// ---- HOD-007 / PCO-006: timetable clashes (same trainer, or the same learners, overlapping on a day)
export async function clashes(scope: Scope) {
  const { courses, trainerOf } = await courseRows(scope);
  const entries = await db.timetableEntry.findMany({
    where: { courseId: { in: courses.map((c: any) => c.id) } },
  });
  const enr = await db.enrollment.findMany({
    where: { courseId: { in: courses.map((c: any) => c.id) } },
    select: { courseId: true, studentId: true },
  });
  const roster = new Map<string, Set<string>>();
  enr.forEach((e: any) => {
    if (!roster.has(e.courseId)) roster.set(e.courseId, new Set());
    roster.get(e.courseId)!.add(e.studentId);
  });
  const cOf = new Map<string, any>(courses.map((c: any) => [c.id, c]));
  const out: any[] = [];
  for (let i = 0; i < entries.length; i++)
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i],
        b = entries[j];
      if (a.courseId === b.courseId || a.dayOfWeek !== b.dayOfWeek) continue;
      if (!(mins(a.startTime) < mins(b.endTime) && mins(b.startTime) < mins(a.endTime))) continue;
      const ca = cOf.get(a.courseId),
        cb = cOf.get(b.courseId);
      const side = (x: any, c: any) => ({ course: c.title, start: x.startTime, end: x.endTime });
      if (ca.trainerId && ca.trainerId === cb.trainerId)
        out.push({
          kind: "trainer",
          day: DAYS[a.dayOfWeek],
          who: trainerOf.get(ca.trainerId) ?? "Trainer",
          a: side(a, ca),
          b: side(b, cb),
          detail: "One trainer is timetabled for two courses at the same time.",
        });
      const shared = [...(roster.get(a.courseId) ?? [])].filter((s) =>
        roster.get(b.courseId)?.has(s),
      );
      if (shared.length)
        out.push({
          kind: "learners",
          day: DAYS[a.dayOfWeek],
          who: `${shared.length} learner${shared.length === 1 ? "" : "s"}`,
          a: side(a, ca),
          b: side(b, cb),
          detail: "The same learners are enrolled in both courses.",
        });
    }
  return { scope: scope.label, checked: entries.length, clashes: out };
}

// ---- HOD-010 / PCO-010: assessment completion
export async function completion(scope: Scope) {
  const { courses } = await courseRows(scope);
  const cTitle = new Map<string, string>(courses.map((c: any) => [c.id, c.title]));
  const assessments = await db.assessment.findMany({
    where: { courseId: { in: courses.map((c: any) => c.id) } },
    orderBy: { title: "asc" },
  });
  const rows = [];
  for (const a of assessments) {
    const enrolled = await db.enrollment.count({ where: { courseId: a.courseId } });
    const subs = await db.submission.findMany({
      where: { assessmentId: a.id, isDraft: false },
      select: { studentUserId: true, score: true, gradedAt: true },
    });
    const submitted = new Set(subs.map((s: any) => s.studentUserId)).size;
    const graded = new Set(
      subs.filter((s: any) => s.gradedAt || s.score != null).map((s: any) => s.studentUserId),
    ).size;
    rows.push({
      assessmentId: a.id,
      assessment: a.title,
      course: cTitle.get(a.courseId) ?? "",
      type: a.type,
      enrolled,
      submitted,
      graded,
      awaitingMarking: submitted - graded,
      notSubmitted: Math.max(0, enrolled - submitted),
      completionPct: pct(graded, enrolled),
      published: !!a.resultsPublished,
    });
  }
  const tot = rows.reduce(
    (t, r) => ({ enrolled: t.enrolled + r.enrolled, graded: t.graded + r.graded }),
    { enrolled: 0, graded: 0 },
  );
  return { scope: scope.label, overallPct: pct(tot.graded, tot.enrolled), rows };
}

// ---- HOD-014: quality findings for the scope's courses and programmes
async function scopedReviews(scope: Scope) {
  return db.qualityReview.findMany({
    where: {
      OR: [
        { subjectType: "course", subjectId: { in: scope.courseIds } },
        { subjectType: "programme", subjectId: { in: scope.programmeIds } },
      ],
    },
    orderBy: { createdAt: "desc" },
  });
}
export async function findings(
  scope: Scope,
): Promise<{ scope: string; open: number; rows: any[] }> {
  const rows = await scopedReviews(scope);
  const who = await personMap(rows.map((r: any) => r.requestedById));
  const ca = await db.correctiveAction.groupBy({
    by: ["qualityReviewId"],
    where: { qualityReviewId: { in: rows.map((r: any) => r.id) } },
    _count: { _all: true },
  });
  const nCa = new Map<string, number>(ca.map((x: any) => [x.qualityReviewId, x._count._all]));
  const open = new Set(["changes_requested", "rejected", "requested", "in_review"]);
  return {
    scope: scope.label,
    open: rows.filter((r: any) => open.has(r.status)).length,
    rows: rows.map((r: any) => ({
      id: r.id,
      title: r.title,
      subject: `${r.subjectType}: ${r.subjectLabel}`,
      kind: r.kind,
      status: r.status,
      finding: r.decisionNote ?? "",
      raisedBy: who.get(r.requestedById)?.name ?? "",
      raisedOn: r.createdAt,
      actions: nCa.get(r.id) ?? 0,
    })),
  };
}

// ---- HOD-015: corrective-action follow-up
export async function corrective(scope: Scope): Promise<{ scope: string; rows: any[] }> {
  const reviews = await scopedReviews(scope);
  const rows = await db.correctiveAction.findMany({
    where: { qualityReviewId: { in: reviews.map((r: any) => r.id) } },
    orderBy: [{ dueDate: "asc" }],
  });
  const who = await personMap(rows.map((r: any) => r.assignedToId));
  const fu = await db.b10Followup.findMany({
    where: { correctiveActionId: { in: rows.map((r: any) => r.id) } },
    orderBy: { createdAt: "asc" },
  });
  const fwho = await personMap(fu.map((f: any) => f.authorId));
  const rev = new Map<string, any>(reviews.map((r: any) => [r.id, r]));
  const now = Date.now();
  return {
    scope: scope.label,
    rows: rows.map((r: any) => ({
      id: r.id,
      description: r.description,
      review: rev.get(r.qualityReviewId)?.title ?? "",
      owner: who.get(r.assignedToId)?.name ?? "",
      due: r.dueDate,
      status: r.status,
      overdue:
        !!r.dueDate && r.dueDate.getTime() < now && !["verified", "closed"].includes(r.status),
      followups: fu
        .filter((f: any) => f.correctiveActionId === r.id)
        .map((f: any) => ({ note: f.note, by: fwho.get(f.authorId)?.name ?? "", at: f.createdAt })),
    })),
  };
}
export async function addFollowup(actor: Actor, scope: Scope, actionId: string, note: string) {
  if (note.trim().length < 10) fail(400, "Write what you followed up (at least 10 characters).");
  const ok = (await corrective(scope)).rows.find((r) => r.id === actionId);
  if (!ok) fail(404, "That corrective action is not in your department.");
  if (["verified", "closed"].includes(ok.status)) fail(409, "That action is already closed.");
  const f = await db.b10Followup.create({
    data: {
      correctiveActionId: actionId,
      authorId: actor.id,
      department: scope.label,
      note: note.trim(),
    },
  });
  const full = await db.correctiveAction.findUnique({
    where: { id: actionId },
    select: { assignedToId: true },
  });
  if (full?.assignedToId && full.assignedToId !== actor.id)
    await notify([full.assignedToId], "Corrective action follow-up", note.trim().slice(0, 200));
  await audit(actor, "b10.followup", f.id, { actionId });
  return { id: f.id };
}

// ---- PCO-008: attendance summaries rolled up to programme
export async function attendance(scope: Scope) {
  const { courses, unitOf } = await courseRows(scope);
  const rec = await db.attendanceRecord.findMany({
    where: { courseId: { in: courses.map((c: any) => c.id) } },
    select: { courseId: true, studentId: true, present: true, sessionDate: true },
  });
  const stu = await db.student.findMany({
    where: { id: { in: scope.studentIds } },
    select: { id: true, fullName: true, programmeId: true },
  });
  const sName = new Map<string, any>(stu.map((s: any) => [s.id, s]));
  const per = new Map<string, { n: number; p: number; days: Set<string> }>();
  const progAgg = new Map<string, { n: number; p: number }>();
  const stuAgg = new Map<string, { n: number; p: number }>();
  for (const r of rec) {
    const pr = unitOf.get(courses.find((c: any) => c.id === r.courseId)?.unitId)?.programmeId ?? "";
    const a = per.get(r.courseId) ?? { n: 0, p: 0, days: new Set() };
    a.n++;
    if (r.present) a.p++;
    a.days.add(r.sessionDate.toISOString().slice(0, 10));
    per.set(r.courseId, a);
    const b = progAgg.get(pr) ?? { n: 0, p: 0 };
    b.n++;
    if (r.present) b.p++;
    progAgg.set(pr, b);
    const c = stuAgg.get(r.studentId) ?? { n: 0, p: 0 };
    c.n++;
    if (r.present) c.p++;
    stuAgg.set(r.studentId, c);
  }
  return {
    scope: scope.label,
    programmes: scope.programmes.map((p) => ({
      programme: p.name,
      records: progAgg.get(p.id)?.n ?? 0,
      presentPct: pct(progAgg.get(p.id)?.p ?? 0, progAgg.get(p.id)?.n ?? 0),
    })),
    courses: courses.map((c: any) => ({
      course: c.title,
      sessions: per.get(c.id)?.days.size ?? 0,
      records: per.get(c.id)?.n ?? 0,
      presentPct: pct(per.get(c.id)?.p ?? 0, per.get(c.id)?.n ?? 0),
    })),
    belowThreshold: [...stuAgg.entries()]
      .map(([id, v]) => ({
        student: sName.get(id)?.fullName ?? "",
        pct: pct(v.p, v.n),
        records: v.n,
      }))
      .filter((s) => s.pct < 75)
      .sort((a, b) => a.pct - b.pct),
  };
}

// ---- PCO-009: at-risk referrals rolled up to programme
export async function referrals(scope: Scope) {
  const rows = await db.supportReferral.findMany({
    where: { studentId: { in: scope.studentIds } },
    orderBy: { createdAt: "desc" },
  });
  const stu = await db.student.findMany({
    where: { id: { in: scope.studentIds } },
    select: { id: true, fullName: true, programmeId: true },
  });
  const sOf = new Map<string, any>(stu.map((s: any) => [s.id, s]));
  const open = rows.filter((r: any) => r.status !== "closed");
  return {
    scope: scope.label,
    open: open.length,
    urgent: open.filter((r: any) => r.urgency === "high" || r.urgency === "urgent").length,
    programmes: scope.programmes.map((p) => ({
      programme: p.name,
      open: open.filter((r: any) => sOf.get(r.studentId)?.programmeId === p.id).length,
      closed: rows.filter(
        (r: any) => r.status === "closed" && sOf.get(r.studentId)?.programmeId === p.id,
      ).length,
    })),
    rows: rows.map((r: any) => ({
      id: r.id,
      student: sOf.get(r.studentId)?.fullName ?? "",
      programme:
        scope.programmes.find((p) => p.id === sOf.get(r.studentId)?.programmeId)?.name ?? "",
      category: r.category,
      reason: r.reason,
      urgency: r.urgency,
      status: r.status,
      ageDays: Math.floor((Date.now() - r.createdAt.getTime()) / 86400000),
    })),
  };
}

// ---- PCO-004: attachment coordination
export async function attachments(scope: Scope) {
  const rows = await db.attachmentPlacement.findMany({
    where: { studentId: { in: scope.studentIds } },
    orderBy: { endDate: "asc" },
  });
  const stu = await db.student.findMany({
    where: { id: { in: scope.studentIds } },
    select: { id: true, fullName: true },
  });
  const emp = await db.employer.findMany({
    where: { id: { in: rows.map((r: any) => r.employerId) } },
    select: { id: true, name: true },
  });
  const visits = await db.b10AttachmentVisit.findMany({
    where: { placementId: { in: rows.map((r: any) => r.id) } },
    orderBy: { visitedOn: "desc" },
  });
  const sN = new Map<string, string>(stu.map((s: any) => [s.id, s.fullName])),
    eN = new Map<string, string>(emp.map((e: any) => [e.id, e.name]));
  const now = Date.now();
  const list = rows.map((r: any) => {
    const mine = visits.filter((v: any) => v.placementId === r.id);
    const daysLeft = Math.ceil((r.endDate.getTime() - now) / 86400000);
    const flags: string[] = [];
    if (r.status === "active" && !r.supervisorName) flags.push("No supervisor named");
    if (r.status === "active" && daysLeft >= 0 && daysLeft <= 14)
      flags.push(`Ends in ${daysLeft} days`);
    if (r.status === "active" && (!mine[0] || now - mine[0].visitedOn.getTime() > 30 * 86400000))
      flags.push("No visit in 30 days");
    return {
      id: r.id,
      student: sN.get(r.studentId) ?? "",
      employer: eN.get(r.employerId) ?? "",
      supervisor: r.supervisorName ?? "",
      start: r.startDate,
      end: r.endDate,
      status: r.status,
      daysLeft,
      flags,
      visits: mine.map((v: any) => ({
        on: v.visitedOn,
        kind: v.kind,
        outcome: v.outcome,
        note: v.note,
      })),
    };
  });
  const byStatus: Record<string, number> = {};
  list.forEach((x: any) => {
    byStatus[x.status] = (byStatus[x.status] ?? 0) + 1;
  });
  return {
    scope: scope.label,
    byStatus,
    needAttention: list.filter((x: any) => x.flags.length).length,
    rows: list,
  };
}
export async function logVisit(
  actor: Actor,
  scope: Scope,
  placementId: string,
  b: { visitedOn: string; kind: string; outcome: string; note?: string },
) {
  if (!["site_visit", "phone_call", "online_meeting"].includes(b.kind))
    fail(400, "Choose how the visit was made.");
  if (!["satisfactory", "concerns", "escalate"].includes(b.outcome))
    fail(400, "Choose an outcome.");
  const when = new Date(b.visitedOn);
  if (Number.isNaN(when.getTime())) fail(400, "Enter the date of the visit.");
  if (when.getTime() > Date.now() + 86400000) fail(400, "A visit cannot be in the future.");
  if (b.outcome !== "satisfactory" && (b.note ?? "").trim().length < 10)
    fail(400, "Describe the concern (10+ characters).");
  const p = await db.attachmentPlacement.findUnique({ where: { id: placementId } });
  if (!p || !scope.studentIds.includes(p.studentId))
    fail(404, "That placement is not in your programmes.");
  const v = await db.b10AttachmentVisit.create({
    data: {
      placementId,
      visitedOn: when,
      kind: b.kind,
      outcome: b.outcome,
      note: (b.note ?? "").trim(),
      byId: actor.id,
    },
  });
  if (b.outcome === "escalate") {
    const att = await db.user.findMany({
      where: { role: "ATTACHMENT_OFFICER", isActive: true },
      select: { id: true },
    });
    await notify(
      att.map((u: any) => u.id),
      "Attachment escalated",
      (b.note ?? "").slice(0, 200),
    );
  }
  await audit(actor, "b10.attachment-visit", v.id, { placementId, outcome: b.outcome });
  return { id: v.id };
}

// ---- HOD-016: authorised departmental exports (scoped CSV, logged)
const csvCell = (v: unknown) => {
  const s = v == null ? "" : v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const DATASETS = [
  "delivery",
  "assessments",
  "findings",
  "corrective",
  "attendance",
] as const;
export async function exportCsv(actor: Actor, scope: Scope, dataset: string) {
  if (!(DATASETS as readonly string[]).includes(dataset))
    fail(400, "Choose one of: " + DATASETS.join(", ") + ".");
  let rows: Record<string, unknown>[] = [];
  if (dataset === "delivery")
    rows = (await delivery(scope)).rows.map(({ issues, courseId, ...r }) => ({
      ...r,
      issues: issues.join("; "),
    }));
  if (dataset === "assessments")
    rows = (await completion(scope)).rows.map(({ assessmentId, ...r }) => r);
  if (dataset === "findings") rows = (await findings(scope)).rows.map(({ id, ...r }) => r);
  if (dataset === "corrective")
    rows = (await corrective(scope)).rows.map((r) => ({
      description: r.description,
      review: r.review,
      owner: r.owner,
      due: r.due,
      status: r.status,
      overdue: r.overdue,
      followups: r.followups.length,
    }));
  if (dataset === "attendance") rows = (await attendance(scope)).courses;
  const cols = rows[0] ? Object.keys(rows[0]) : [];
  const csv = [cols.join(","), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(","))].join(
    "\n",
  );
  await audit(actor, "b10.export", scope.label, {
    dataset,
    rows: rows.length,
    department: scope.label,
  });
  return {
    filename: `${scope.label.replace(/[^A-Za-z0-9]+/g, "-").toLowerCase()}-${dataset}-${new Date().toISOString().slice(0, 10)}.csv`,
    rows: rows.length,
    csv,
  };
}
export async function exportLog(scope: Scope) {
  const rows = await db.auditLog.findMany({
    where: { action: "b10.export", entityId: scope.label },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  const who = await personMap(rows.map((r: any) => r.userId));
  return rows.map((r: any) => ({
    at: r.createdAt,
    by: who.get(r.userId)?.name ?? "",
    dataset: r.metadata?.dataset,
    rows: r.metadata?.rows,
  }));
}

// ---- coordinator assignments (office roles)
export async function assignments() {
  const rows = await db.b10ProgrammeCoordinator.findMany({ orderBy: { createdAt: "desc" } });
  const who = await personMap(rows.map((r: any) => r.userId));
  const progs = await db.programme.findMany({
    where: { id: { in: rows.map((r: any) => r.programmeId) } },
    select: { id: true, name: true },
  });
  const pN = new Map<string, string>(progs.map((p: any) => [p.id, p.name]));
  return rows.map((r: any) => ({
    id: r.id,
    coordinator: who.get(r.userId)?.name ?? "",
    email: who.get(r.userId)?.email ?? "",
    programme: pN.get(r.programmeId) ?? "",
  }));
}
export async function coordinatorPicker() {
  const u = await db.user.findMany({
    where: { role: "PROGRAMME_COORDINATOR", isActive: true },
    select: { id: true },
  });
  const m = await personMap(u.map((x: any) => x.id));
  return u.map((x: any) => ({
    id: x.id,
    name: m.get(x.id)?.name ?? "",
    email: m.get(x.id)?.email ?? "",
  }));
}
export async function assign(actor: Actor, userId: string, programmeId: string) {
  const u = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (!u || u.role !== "PROGRAMME_COORDINATOR") fail(400, "Pick a programme coordinator.");
  if (!(await db.programme.findUnique({ where: { id: programmeId }, select: { id: true } })))
    fail(404, "Programme not found.");
  if (
    await db.b10ProgrammeCoordinator.findUnique({
      where: { userId_programmeId: { userId, programmeId } },
    })
  )
    fail(409, "They already coordinate that programme.");
  const r = await db.b10ProgrammeCoordinator.create({
    data: { userId, programmeId, assignedById: actor.id },
  });
  await notify([userId], "Programme assigned", "You now coordinate a new programme.");
  await audit(actor, "b10.coordinator-assign", r.id, { programmeId });
  return { id: r.id };
}
export async function unassign(actor: Actor, id: string) {
  const r = await db.b10ProgrammeCoordinator.findUnique({ where: { id } });
  if (!r) fail(404, "Assignment not found.");
  await db.b10ProgrammeCoordinator.delete({ where: { id } });
  await audit(actor, "b10.coordinator-unassign", id, { programmeId: r.programmeId });
  return { ok: true };
}
