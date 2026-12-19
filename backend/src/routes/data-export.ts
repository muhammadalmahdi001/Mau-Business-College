import { Router } from "express";
import { assertBusinessRecordAccess } from "../lib/business-record-gate-service.js"; // B3 ROOT-026
import { objectsToCsv, csvFileName, sendCsv as sendCsvFile } from "../lib/csv-export.js";
import { recordDataExport } from "../lib/security-audit-service.js";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest, JWT_SECRET } from "../middleware/auth.js";
import { mayExport, exportKindsFor, anonymiseResults } from "../lib/data-import-rules.js"; // A19
import { withdrawnUserIds } from "../lib/consent-service.js"; // A19
import { resolvePseudonymSecret } from "../lib/pseudonym-secret.js"; // A19

// AD034 — Data Export. AD033's data-import.ts generalised bulk import
// beyond KUCCPS-only; this is the symmetric export side, generalised
// beyond kuccps.ts's KUCCPS-specific intake export. Every endpoint here
// streams a real CSV built from a live Prisma query — no placeholder rows.
export const dataExportRouter = Router();

// A15 (SEC011/SEC025/SEC043): formulas neutralised, header-safe file name, and every export is audit-logged.
async function sendCsv(
  req: AuthedRequest,
  res: import("express").Response,
  name: string,
  rows: Record<string, unknown>[],
  columns: string[],
  filters?: Record<string, unknown>,
) {
  await recordDataExport(req.user!.id, name, rows.length, filters, req.ip);
  sendCsvFile(res, csvFileName(name), objectsToCsv(rows as never, columns));
}

dataExportRouter.get(
  "/students.csv",
  requireAuth,
  requireRole("REGISTRAR", "ADMISSIONS_OFFICER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const { programmeId, academicStatus } = req.query;
    const students = await prisma.student.findMany({
      where: {
        ...(typeof programmeId === "string" ? { programmeId } : {}),
        ...(typeof academicStatus === "string" ? { academicStatus: academicStatus as never } : {}),
      },
      include: { programme: { select: { name: true } }, user: { select: { email: true } } },
      orderBy: { studentNumber: "asc" },
    });

    await sendCsv(
      req,
      res,
      "students-export",
      students.map((s) => ({
        student_number: s.studentNumber,
        admission_number: s.admissionNumber,
        full_name: s.fullName,
        email: s.user.email,
        programme: s.programme.name,
        intake: s.intake,
        study_mode: s.studyMode,
        academic_status: s.academicStatus,
      })),
      [
        "student_number",
        "admission_number",
        "full_name",
        "email",
        "programme",
        "intake",
        "study_mode",
        "academic_status",
      ],
      {
        programmeId: typeof programmeId === "string" ? programmeId : undefined,
        academicStatus: typeof academicStatus === "string" ? academicStatus : undefined,
      },
    );
  },
);

dataExportRouter.get(
  "/staff.csv",
  requireAuth,
  requireRole("HR_OFFICER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    await assertBusinessRecordAccess(
      { id: req.user!.id, role: req.user!.role },
      "hr_personnel",
    ).catch((e) => {
      res.status(e.status ?? 403).json({ message: e.message });
      return null;
    }); // B3 ROOT-026
    if (res.headersSent) return;
    const staff = await prisma.staffProfile.findMany({
      include: { user: { select: { email: true, role: true, isActive: true } } },
      orderBy: { fullName: "asc" },
    });

    await sendCsv(
      req,
      res,
      "staff-export",
      staff.map((s) => ({
        full_name: s.fullName,
        email: s.user.email,
        role: s.user.role,
        department: s.department ?? "",
        is_active: s.user.isActive,
      })),
      ["full_name", "email", "role", "department", "is_active"],
    );
  },
);

dataExportRouter.get(
  "/courses.csv",
  requireAuth,
  requireRole("PROGRAMME_COORDINATOR", "REGISTRAR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const courses = await prisma.course.findMany({
      include: {
        unit: { select: { code: true, title: true } },
        trainer: { select: { fullName: true } },
      },
      orderBy: { title: "asc" },
    });

    await sendCsv(
      req,
      res,
      "courses-export",
      courses.map((c) => ({
        title: c.title,
        unit_code: c.unit.code,
        unit_title: c.unit.title,
        trainer: c.trainer?.fullName ?? "",
        published: Boolean(c.publishedAt),
      })),
      ["title", "unit_code", "unit_title", "trainer", "published"],
    );
  },
);

// Per-assessment results export — real graded submissions, not a
// placeholder row per student.
dataExportRouter.get(
  "/results.csv",
  requireAuth,
  requireRole("EXAMINATION_OFFICER", "REGISTRAR", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const { assessmentId } = req.query;
    if (typeof assessmentId !== "string")
      return res.status(400).json({ message: "Provide assessmentId." });

    const assessment = await prisma.assessment.findUnique({ where: { id: assessmentId } });
    if (!assessment) return res.status(404).json({ message: "Assessment not found." });

    const submissions = await prisma.submission.findMany({
      where: { assessmentId },
      orderBy: { submittedAt: "asc" },
    });

    await sendCsv(
      req,
      res,
      `results ${assessment.title}`,
      submissions.map((s) => ({
        student_user_id: s.studentUserId,
        score: s.score ?? "",
        graded_at: s.gradedAt?.toISOString() ?? "",
        integrity_flag: s.integrityFlag,
      })),
      ["student_user_id", "score", "graded_at", "integrity_flag"],
      { assessmentId },
    );
  },
);

// A19 (DATA022) — which export kinds the signed-in role may run, from the same matrix the routes below use.
dataExportRouter.get("/kinds", requireAuth, (req: AuthedRequest, res) => {
  res.json({ kinds: exportKindsFor(req.user!.role) });
});

// A19 (DATA025) — one course's graded results with the unit, assessment, score, total and percentage.
dataExportRouter.get("/grades.csv", requireAuth, async (req: AuthedRequest, res) => {
  if (!mayExport(req.user!.role, "grades"))
    return res.status(403).json({ message: "Your role cannot export grades." });
  const { courseId } = req.query;
  if (typeof courseId !== "string") return res.status(400).json({ message: "Provide courseId." });
  const course = await prisma.course.findUnique({
    where: { id: courseId },
    include: { unit: { select: { code: true, title: true } } },
  });
  if (!course) return res.status(404).json({ message: "Course not found." });
  const subs = await prisma.submission.findMany({
    where: { assessment: { courseId }, score: { not: null }, isDraft: false },
    orderBy: [{ assessmentId: "asc" }, { submittedAt: "asc" }],
    take: 50_000,
    include: { assessment: { select: { title: true, type: true, totalMarks: true } } },
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(subs.map((x) => x.studentUserId))] } },
    select: { id: true, email: true, student: { select: { admissionNumber: true } } },
  });
  const by = new Map(users.map((u) => [u.id, u]));
  await sendCsv(
    req,
    res,
    `grades ${course.unit.code}`,
    subs.map((x) => ({
      admission_number: by.get(x.studentUserId)?.student?.admissionNumber ?? "",
      student_email: by.get(x.studentUserId)?.email ?? "",
      unit_code: course.unit.code,
      unit_title: course.unit.title,
      assessment: x.assessment?.title ?? "",
      type: String(x.assessment?.type ?? ""),
      score: x.score ?? "",
      total_marks: x.assessment?.totalMarks ?? "",
      percent: x.assessment?.totalMarks
        ? Math.round(((x.score ?? 0) / x.assessment.totalMarks) * 1000) / 10
        : "",
      graded_at: x.gradedAt?.toISOString() ?? "",
    })),
    [
      "admission_number",
      "student_email",
      "unit_code",
      "unit_title",
      "assessment",
      "type",
      "score",
      "total_marks",
      "percent",
      "graded_at",
    ],
    { courseId },
  );
});

// A19 (DATA027, DATA031) — anonymised analytics: pseudonymous student, unit, percentage, month. No names, e-mails or exact dates;
// people who withdrew research consent and units with fewer than 5 students are left out.
dataExportRouter.get("/analytics.csv", requireAuth, async (req: AuthedRequest, res) => {
  if (!mayExport(req.user!.role, "analytics"))
    return res.status(403).json({ message: "Your role cannot export analytics." });
  const { secret, problem } = resolvePseudonymSecret(process.env, JWT_SECRET);
  if (!secret) return res.status(503).json({ message: problem, code: "NOT_CONFIGURED" });
  const withdrawn = await withdrawnUserIds("research_use");
  const subs = await prisma.submission.findMany({
    where: {
      score: { not: null },
      isDraft: false,
      assessmentId: { not: null },
      studentUserId: { notIn: withdrawn },
    },
    orderBy: { gradedAt: "asc" },
    take: 100_000,
    select: {
      studentUserId: true,
      score: true,
      gradedAt: true,
      submittedAt: true,
      assessment: {
        select: { totalMarks: true, course: { select: { unit: { select: { code: true } } } } },
      },
    },
  });
  const out = anonymiseResults(
    subs
      .filter((x) => x.assessment && x.assessment.totalMarks > 0)
      .map((x) => ({
        studentId: x.studentUserId,
        unitCode: x.assessment!.course.unit.code,
        percent: ((x.score ?? 0) / x.assessment!.totalMarks) * 100,
        at: x.gradedAt ?? x.submittedAt,
      })),
    secret,
  );
  if (out.suppressedRows) res.setHeader("X-Suppressed-Rows", String(out.suppressedRows));
  await sendCsv(
    req,
    res,
    "analytics anonymised",
    out.rows as unknown as Record<string, unknown>[],
    ["student", "unitCode", "percent", "month"],
    { suppressedRows: out.suppressedRows, excludedConsentWithdrawn: withdrawn.length },
  );
});
