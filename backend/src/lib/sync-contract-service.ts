// A29 (INTG001/003/004/005/008/010/034, EXM047, GRD041) — database side of the sync contract in sync-contract-rules.ts.
// Export reads live rows; import is dry-run first, idempotent on a sender key, and never creates records that have their own
// approval path (students are admitted, enrolments go through registration, results and competencies through verification).
import { prisma } from "./prisma.js";
import { syncMoodleEnrolment } from "./course-enrolment-sync.js";
import {
  SYNC_ENTITIES,
  SyncEntity,
  SyncRow,
  SyncRowError,
  SyncSummary,
  duplicateProblems,
  idempotencyKeyProblem,
  keyOf,
  readProblem,
  rowProblems,
  writeProblem,
} from "./sync-contract-rules.js";

type Actor = { id: string; role: string };
const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const MAX_EXPORT = 5000;

export async function exportRows(
  actor: Actor,
  entity: SyncEntity,
  filters: { programmeId?: string } = {},
): Promise<SyncRow[]> {
  const p = readProblem(entity, actor.role);
  if (p) throw fail(403, p);

  if (entity === "students") {
    const list = await prisma.student.findMany({
      where: filters.programmeId ? { programmeId: filters.programmeId } : {},
      select: {
        admissionNumber: true,
        studentNumber: true,
        fullName: true,
        intake: true,
        studyMode: true,
        academicStatus: true,
        user: { select: { email: true } },
        programme: { select: { slug: true, kuccpsCode: true } },
      },
      orderBy: { admissionNumber: "asc" },
      take: MAX_EXPORT,
    });
    return list.map((s) => ({
      admissionNumber: s.admissionNumber,
      studentNumber: s.studentNumber,
      fullName: s.fullName,
      email: s.user.email,
      programmeCode: s.programme.kuccpsCode ?? s.programme.slug,
      intake: s.intake,
      studyMode: s.studyMode,
      academicStatus: s.academicStatus,
    }));
  }

  if (entity === "staff") {
    const list = await prisma.trainer.findMany({
      select: {
        staffNumber: true,
        fullName: true,
        department: true,
        tvetaLicenceNumber: true,
        licenceExpiry: true,
        user: { select: { email: true } },
      },
      orderBy: { staffNumber: "asc" },
      take: MAX_EXPORT,
    });
    return list.map((t) => ({
      staffNumber: t.staffNumber,
      fullName: t.fullName,
      email: t.user.email,
      department: t.department,
      tvetaLicenceNumber: t.tvetaLicenceNumber,
      licenceExpiry: iso(t.licenceExpiry),
    }));
  }

  if (entity === "enrolments") {
    const list = await prisma.enrollment.findMany({
      where: filters.programmeId ? { student: { programmeId: filters.programmeId } } : {},
      select: {
        semester: true,
        status: true,
        finalGrade: true,
        student: { select: { admissionNumber: true } },
        unit: { select: { code: true } },
      },
      orderBy: { createdAt: "asc" },
      take: MAX_EXPORT,
    });
    return list.map((e) => ({
      admissionNumber: e.student.admissionNumber,
      unitCode: e.unit.code,
      semester: e.semester,
      status: e.status,
      finalGrade: e.finalGrade,
    }));
  }

  if (entity === "grades") {
    // Only results the programme has approved leave the building (EXM047/GRD041): an unapproved mark is still provisional.
    const subs = await prisma.submission.findMany({
      where: {
        assessmentId: { not: null },
        score: { not: null },
        isDraft: false,
        assessment: {
          resultsApprovedAt: { not: null },
          ...(filters.programmeId
            ? { course: { unit: { programmeId: filters.programmeId } } }
            : {}),
        },
      },
      select: {
        studentUserId: true,
        score: true,
        competencyResult: true,
        gradedAt: true,
        assessment: {
          select: {
            title: true,
            totalMarks: true,
            resultsApprovedAt: true,
            course: { select: { unitId: true, unit: { select: { code: true } } } },
          },
        },
      },
      orderBy: { gradedAt: "asc" },
      take: MAX_EXPORT,
    });
    const userIds = [...new Set(subs.map((s) => s.studentUserId))];
    const students = await prisma.student.findMany({
      where: { userId: { in: userIds } },
      select: { id: true, userId: true, admissionNumber: true },
    });
    const byUser = new Map(students.map((s) => [s.userId, s]));
    const enrols = await prisma.enrollment.findMany({
      where: { studentId: { in: students.map((s) => s.id) } },
      select: { studentId: true, unitId: true, semester: true },
      orderBy: { createdAt: "desc" },
    });
    const semester = new Map<string, string>();
    for (const e of enrols) {
      const k = `${e.studentId}|${e.unitId}`;
      if (!semester.has(k)) semester.set(k, e.semester);
    } // latest enrolment wins
    return subs.flatMap((s) => {
      const st = byUser.get(s.studentUserId);
      if (!st || !s.assessment) return [];
      return [
        {
          admissionNumber: st.admissionNumber,
          unitCode: s.assessment.course.unit.code,
          semester: semester.get(`${st.id}|${s.assessment.course.unitId}`) ?? null,
          assessment: s.assessment.title,
          score: s.score ?? null,
          totalMarks: s.assessment.totalMarks,
          competencyResult: s.competencyResult,
          approved: "true",
          gradedAt: iso(s.gradedAt),
        },
      ];
    });
  }

  const recs = await prisma.competencyRecord.findMany({
    where: filters.programmeId ? { student: { programmeId: filters.programmeId } } : {},
    select: {
      level: true,
      assessmentScore: true,
      achievedAt: true,
      trainerVerifiedById: true,
      student: { select: { admissionNumber: true } },
      competency: { select: { name: true } },
    },
    orderBy: { createdAt: "asc" },
    take: MAX_EXPORT,
  });
  return recs.map((r) => ({
    admissionNumber: r.student.admissionNumber,
    competency: r.competency.name,
    level: r.level,
    assessmentScore: r.assessmentScore,
    achievedAt: iso(r.achievedAt),
    trainerVerified: r.trainerVerifiedById ? "true" : "false",
  }));
}

async function applyRow(
  entity: SyncEntity,
  row: SyncRow,
  dryRun: boolean,
): Promise<"created" | "updated" | "unchanged" | { error: Omit<SyncRowError, "row" | "key"> }> {
  const err = (field: string, message: string) => ({ error: { field, message } });

  if (entity === "students") {
    const s = await prisma.student.findUnique({
      where: { admissionNumber: String(row.admissionNumber) },
      select: {
        id: true,
        fullName: true,
        intake: true,
        studyMode: true,
        academicStatus: true,
        programmeId: true,
        user: { select: { email: true } },
      },
    });
    if (!s)
      return err(
        "admissionNumber",
        "No such student. Students are created through admission, not an upload.",
      );
    if (row.email && String(row.email).toLowerCase() !== s.user.email.toLowerCase())
      return err(
        "email",
        "Differs from the account's email. Login emails change only through the account owner.",
      );
    let programmeId = s.programmeId;
    if (row.programmeCode) {
      const prog = await prisma.programme.findFirst({
        where: {
          OR: [{ slug: String(row.programmeCode) }, { kuccpsCode: String(row.programmeCode) }],
        },
        select: { id: true },
      });
      if (!prog) return err("programmeCode", "No programme has that code.");
      programmeId = prog.id;
    }
    const data = {
      fullName: row.fullName ? String(row.fullName) : s.fullName,
      intake: row.intake ? String(row.intake) : s.intake,
      studyMode: row.studyMode ? String(row.studyMode) : s.studyMode,
      academicStatus: row.academicStatus
        ? (String(row.academicStatus).toUpperCase() as typeof s.academicStatus)
        : s.academicStatus,
      programmeId,
    };
    if (
      data.fullName === s.fullName &&
      data.intake === s.intake &&
      data.studyMode === s.studyMode &&
      data.academicStatus === s.academicStatus &&
      programmeId === s.programmeId
    )
      return "unchanged";
    if (!dryRun) await prisma.student.update({ where: { id: s.id }, data });
    return "updated";
  }

  if (entity === "staff") {
    const t = await prisma.trainer.findUnique({
      where: { staffNumber: String(row.staffNumber) },
      select: {
        id: true,
        fullName: true,
        department: true,
        tvetaLicenceNumber: true,
        licenceExpiry: true,
        user: { select: { email: true } },
      },
    });
    if (!t)
      return err(
        "staffNumber",
        "No such staff member. Staff accounts are created by the administrator, not an upload.",
      );
    if (row.email && String(row.email).toLowerCase() !== t.user.email.toLowerCase())
      return err("email", "Differs from the account's email.");
    const licence = row.tvetaLicenceNumber ? String(row.tvetaLicenceNumber) : t.tvetaLicenceNumber;
    const expiry = row.licenceExpiry ? new Date(String(row.licenceExpiry)) : t.licenceExpiry;
    const data = {
      fullName: row.fullName ? String(row.fullName) : t.fullName,
      department: row.department ? String(row.department) : t.department,
      tvetaLicenceNumber: licence,
      licenceExpiry: expiry,
    };
    const licenceChanged = licence !== t.tvetaLicenceNumber;
    if (
      data.fullName === t.fullName &&
      data.department === t.department &&
      !licenceChanged &&
      iso(expiry) === iso(t.licenceExpiry)
    )
      return "unchanged";
    // A TVETA check applies to one licence number; a new number is unverified until someone checks it.
    if (!dryRun)
      await prisma.trainer.update({
        where: { id: t.id },
        data: {
          ...data,
          ...(licenceChanged
            ? { licenceVerified: false, licenceVerifiedAt: null, licenceVerifiedById: null }
            : {}),
        },
      });
    return "updated";
  }

  // enrolments: only an existing registration can be changed; creating one skips prerequisite checks (LMS020).
  const st = await prisma.student.findUnique({
    where: { admissionNumber: String(row.admissionNumber) },
    select: { id: true, programmeId: true },
  });
  if (!st) return err("admissionNumber", "No such student.");
  const unit = await prisma.unit.findFirst({
    where: { code: String(row.unitCode), programmeId: st.programmeId },
    select: { id: true },
  });
  if (!unit) return err("unitCode", "No unit with that code in the student's programme.");
  const e = await prisma.enrollment.findUnique({
    where: {
      studentId_unitId_semester: {
        studentId: st.id,
        unitId: unit.id,
        semester: String(row.semester),
      },
    },
    select: { id: true, status: true, finalGrade: true },
  });
  if (!e)
    return err(
      "semester",
      "No such enrolment. Register the student through course registration (prerequisites apply).",
    );
  const grade = row.finalGrade ? String(row.finalGrade) : null;
  if (e.status === String(row.status) && (e.finalGrade ?? null) === grade) return "unchanged";
  if (!dryRun) {
    await prisma.enrollment.update({
      where: { id: e.id },
      data: { status: String(row.status), finalGrade: grade },
    });
    if (row.status === "withdrawn" && e.status !== "withdrawn")
      await syncMoodleEnrolment(e.id, "unenrol"); // best effort, never fails the import
  }
  return "updated";
}

export async function importRows(
  actor: Actor,
  entity: SyncEntity,
  rows: SyncRow[],
  opts: {
    dryRun: boolean;
    idempotencyKey?: string;
    envelopeErrors?: SyncRowError[];
    source: string;
  },
): Promise<SyncSummary> {
  const p = writeProblem(entity, actor.role);
  if (p) throw fail(403, p);
  if (!opts.dryRun) {
    const kp = idempotencyKeyProblem(opts.idempotencyKey);
    if (kp) throw fail(400, kp);
    const prior = await prisma.auditLog.findFirst({
      where: {
        action: "SYNC_IMPORT",
        entityType: "SyncImport",
        entityId: `${entity}:${opts.idempotencyKey}`,
      },
      select: { metadata: true },
    });
    if (prior?.metadata) return { ...(prior.metadata as unknown as SyncSummary), replayed: true };
  }
  const errors: SyncRowError[] = [
    ...(opts.envelopeErrors ?? []),
    ...duplicateProblems(entity, rows),
  ];
  const skip = new Set<number>(errors.filter((e) => e.row > 0).map((e) => e.row));
  const summary: SyncSummary = {
    entity,
    dryRun: opts.dryRun,
    received: rows.length,
    created: 0,
    updated: 0,
    unchanged: 0,
    rejected: 0,
    errors,
  };

  if ((opts.envelopeErrors ?? []).some((e) => e.row === 0)) {
    summary.rejected = rows.length;
    return summary;
  } // a bad envelope applies nothing

  for (let i = 0; i < rows.length; i++) {
    const rowNo = i + 1;
    const own = rowProblems(entity, rows[i], rowNo);
    errors.push(...own);
    if (own.length || skip.has(rowNo)) {
      summary.rejected++;
      continue;
    }
    try {
      const r = await applyRow(entity, rows[i], opts.dryRun);
      if (typeof r === "string") summary[r]++;
      else {
        summary.rejected++;
        errors.push({ row: rowNo, key: keyOf(entity, rows[i]), ...r.error });
      }
    } catch (e) {
      summary.rejected++;
      errors.push({
        row: rowNo,
        key: keyOf(entity, rows[i]),
        field: "row",
        message: e instanceof Error ? e.message.slice(0, 160) : "Could not be saved.",
      });
    }
  }
  summary.errors = errors.slice(0, 200);
  if (!opts.dryRun) {
    await prisma.auditLog.create({
      data: {
        userId: actor.id,
        action: "SYNC_IMPORT",
        entityType: "SyncImport",
        entityId: `${entity}:${opts.idempotencyKey}`,
        metadata: JSON.parse(JSON.stringify({ ...summary, source: opts.source })),
      },
    });
  }
  return summary;
}

/** Last runs per record type for the admin page: when, by whom, what happened. */
export async function syncHistory(take = 20) {
  const rows = await prisma.auditLog.findMany({
    where: { action: { in: ["SYNC_IMPORT", "DATA_EXPORT_SYNC"] } },
    orderBy: { createdAt: "desc" },
    take,
    select: {
      id: true,
      action: true,
      entityId: true,
      createdAt: true,
      metadata: true,
      user: { select: { email: true } },
    },
  });
  return rows.map((r) => {
    const m = (r.metadata ?? {}) as Partial<SyncSummary> & { count?: number };
    return {
      id: r.id,
      kind: r.action === "SYNC_IMPORT" ? "import" : "export",
      entity: String(r.entityId).split(":")[0],
      at: r.createdAt,
      by: r.user?.email ?? "system",
      count: r.action === "SYNC_IMPORT" ? (m.received ?? 0) : (m.count ?? 0),
      updated: m.updated ?? 0,
      rejected: m.rejected ?? 0,
    };
  });
}

export async function recordSyncExport(
  actor: Actor,
  entity: SyncEntity,
  count: number,
  format: string,
) {
  await prisma.auditLog.create({
    data: {
      userId: actor.id,
      action: "DATA_EXPORT_SYNC",
      entityType: "SyncExport",
      entityId: `${entity}:${format}`,
      metadata: { count, format },
    },
  });
}

export const entityLabel = (e: SyncEntity) => SYNC_ENTITIES[e].label;
