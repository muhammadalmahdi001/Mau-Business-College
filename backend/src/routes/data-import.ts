// AD033 — Data Import: flexible CSV import for students, results, courses, staff
import { Router, Request, Response } from "express";
import { requireAuth } from "../middleware/auth.js";
import { prisma } from "../lib/prisma.js";
import { parse } from "csv-parse/sync";
import { ENTITIES, applyMapping, autoMap, dedupeKeys, duplicatesInFile, mayImport, summarisePreview, templateCsv, validateRow, type Entity, type Mapping, type RowIssue } from "../lib/data-import-rules.js"; // A19
import { existingLines, importQuestions, roleChanges } from "../lib/data-import-service.js"; // A19
import { toCsv } from "../lib/quiz-engine.js"; // A19
import { isNewEntity, isSensitive, type Outcome } from "../lib/a37-data-rules.js"; // A37 DATA002–DATA021
import { IMPORTERS37 } from "../lib/import-registry-37.js";
import { gate as policyGate, parsePolicy, recordOutcome } from "../lib/partial-import-service.js";
import { needsApproval, releaseStaged, stage as stageForApproval } from "../lib/import-approval-service.js";
import { previewChanges } from "../lib/bulk-user-update-service.js";
import { assertBusinessRecordAccess } from "../lib/business-record-gate-service.js"; // B4 ROOT-026: importStaff() writes personnel records

const router = Router();

// A19 — rules live in lib/data-import-rules.ts, database checks in lib/data-import-service.ts.
const ENTITY_LIST = Object.keys(ENTITIES) as Entity[];

async function roleOf(req: Request): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: (req as any).user?.id || "" }, select: { role: true } });
  return user?.role ?? "";
}

/** Parse, map, validate and look for duplicates. Writes nothing. */
async function prepare(importType: string, csvText: unknown, mappingIn: unknown) {
  if (!ENTITY_LIST.includes(importType as Entity)) throw Object.assign(new Error("Unsupported import type"), { status: 400 });
  if (typeof csvText !== "string" || csvText.length > 5_000_000) throw Object.assign(new Error("CSV must be text no larger than 5 MB"), { status: 400 });
  let raw: Record<string, string>[];
  try { raw = parseCsv(csvText); } catch (e: any) { throw Object.assign(new Error(e?.message?.includes("column name") ? e.message : "The file is not valid CSV"), { status: 400 }); }
  if (!raw.length || raw.length > 10_000) throw Object.assign(new Error("CSV must contain 1 to 10,000 data rows"), { status: 400 });
  const entity = importType as Entity;
  const headers = Object.keys(raw[0]);
  const override = mappingIn && typeof mappingIn === "object" ? (mappingIn as Mapping) : {};
  const { mapping, missingRequired, unmatchedHeaders } = autoMap(entity, headers, override);
  const rows = applyMapping(entity, raw, mapping);
  const issues: RowIssue[] = [];
  if (!missingRequired.length) rows.forEach((r, i) => { const p = validateRow(entity, r); if (p.length) issues.push({ line: i + 2, key: dedupeKeys(entity, r)[0] ?? "", problems: p }); });
  const dupFile = missingRequired.length ? new Map<number, number>() : duplicatesInFile(entity, rows);
  const existing = missingRequired.length ? new Map<number, string>() : await existingLines(entity, rows);
  return { entity, raw, rows, headers, mapping, missingRequired, unmatchedHeaders, issues, dupFile, existing };
}

const fail = (res: Response, e: any) => res.status(e?.status ?? 500).json({ message: e?.status ? e.message : "Import failed. Nothing was changed by the failed step; check the file and try again." });

// GET /api/data-import/templates/:entity.csv — a header row plus one example row (A19)
router.get("/templates/:entity.csv", requireAuth, async (req: Request, res: Response) => {
  const entity = req.params.entity as Entity;
  if (!ENTITY_LIST.includes(entity)) return res.status(404).json({ message: "Unknown import type" });
  if (!mayImport(await roleOf(req), entity)) return res.status(403).json({ message: `Your role cannot import ${ENTITIES[entity].label.toLowerCase()}` });
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${entity}-import-template.csv"`);
  res.send(templateCsv(entity));
});

// POST /api/data-import/preview — check a CSV without committing (A19: mapping, validation, duplicates)
router.post("/preview", requireAuth, async (req: Request, res: Response) => {
  const { importType, csvText, mapping: mappingIn } = req.body ?? {};
  if (ENTITY_LIST.includes(importType) && !mayImport(await roleOf(req), importType)) return res.status(403).json({ message: `Your role cannot import ${ENTITIES[importType as Entity].label.toLowerCase()}` });
  try {
    const p = await prepare(importType, csvText, mappingIn);
    const changes = p.entity === "staff" && !p.missingRequired.length ? await roleChanges(p.rows) : [];
    const userChanges = p.entity === "userupdates" && !p.missingRequired.length ? await previewChanges(p.rows) : []; // A37 DATA012
    res.json({
      totalRows: p.raw.length, headers: p.headers, preview: p.raw.slice(0, 5), expectedFields: ENTITIES[p.entity].columns.map((c) => c.name),
      columns: ENTITIES[p.entity].columns, mapping: p.mapping, missingRequired: p.missingRequired, unmatchedHeaders: p.unmatchedHeaders,
      summary: summarisePreview(p.raw.length, p.issues, p.dupFile, new Set(p.existing.keys())),
      issues: p.issues.slice(0, 50).map((i) => ({ row: i.line, key: i.key, problems: i.problems })),
      duplicates: [...p.dupFile].slice(0, 50).map(([row, first]) => ({ row, firstSeenOnRow: first })),
      alreadyExist: [...p.existing].slice(0, 50).map(([row, reason]) => ({ row, reason })),
      roleChanges: changes.slice(0, 50),
      userChanges: userChanges.slice(0, 200),
    });
  } catch (e) { fail(res, e); }
});

// POST /api/data-import — execute the import. Rows with problems, repeats and records that already exist are skipped and reported; the rest are imported.
// A37: `policy` ("skip_bad" default | "abort_on_error"), sensitive imports wait for a second approver when `data.requireImportApproval` is on (send `approvalSessionId` to run an approved one),
// created ids / failed rows are recorded on the session so it can be rolled back or resumed.
router.post("/", requireAuth, async (req: Request, res: Response) => {
  let { importType, csvText, fileName, mapping: mappingIn } = req.body ?? {};
  const approvalSessionId = typeof req.body?.approvalSessionId === "string" ? req.body.approvalSessionId : null;
  const policy = parsePolicy(req.body?.policy);
  const userId = (req as any).user?.id || "";
  const role = await roleOf(req);
  try {
    let approval: { approvedById: string; approvedAt: Date } | null = null;
    if (approvalSessionId) { // A37 DATA021: run exactly the file that was approved, not whatever the client sends now
      const staged = await releaseStaged({ id: userId }, approvalSessionId);
      importType = staged.entity; csvText = staged.csvText; mappingIn = staged.mapping; approval = { approvedById: staged.approvedById, approvedAt: staged.approvedAt };
    }
    if (ENTITY_LIST.includes(importType) && !mayImport(role, importType)) return res.status(403).json({ message: `Your role cannot import ${ENTITIES[importType as Entity].label.toLowerCase()}` });
    const p = await prepare(importType, csvText, mappingIn);
    if (p.missingRequired.length) return res.status(400).json({ message: `Map these columns before importing: ${p.missingRequired.join(", ")}` });

    const errors: { row: number; error: string; message: string }[] = [];
    const skip = new Set<number>();
    const add = (row: number, msg: string) => { skip.add(row); errors.push({ row, error: msg, message: msg }); };
    p.issues.forEach((i) => add(i.line, i.problems.join("; ")));
    p.dupFile.forEach((first, row) => { if (!skip.has(row)) add(row, `Repeats row ${first} of this file`); });
    p.existing.forEach((reason, row) => { if (!skip.has(row)) add(row, reason); });
    if (p.entity === "staff") await assertBusinessRecordAccess({ id: userId, role }, "hr_personnel", { write: true }); // B4 ROOT-026: refuse (and log) before staging or writing
    policyGate(policy, skip.size); // A37 DATA019: all-or-nothing imports stop here, before anything is written

    if (!approval && (await needsApproval(importType))) { // A37 DATA021
      const staged = await stageForApproval({ id: userId, role }, { entity: importType, fileName: typeof fileName === "string" ? fileName : "upload.csv", csvText, mapping: p.mapping, totalRows: p.raw.length, headers: p.headers });
      return res.status(202).json(staged);
    }

    const keep = p.rows.map((r, i) => ({ r, line: i + 2 })).filter((x) => !skip.has(x.line));
    const changes = p.entity === "staff" ? await roleChanges(keep.map((k) => k.r)) : [];
    const goodRows = keep.map((k) => k.r);
    let successRows = 0;
    let handlerErrors: { row: number; error: string }[] = [];
    let createdIds: { type: string; id: string }[] = [];
    let userChanges: import("../lib/a37-data-rules.js").Change[] = [];
    if (goodRows.length) {
      if (isNewEntity(p.entity)) { const r = await IMPORTERS37[p.entity].commit({ id: userId, role }, keep); ({ successRows, errors: handlerErrors } = r); createdIds = r.createdIds; userChanges = r.changes ?? []; }
      else if (p.entity === "students") ({ successRows, errors: handlerErrors, createdIds } = await importStudents(goodRows));
      else if (p.entity === "results") ({ successRows, errors: handlerErrors } = await importResults(goodRows));
      else if (p.entity === "staff") ({ successRows, errors: handlerErrors } = await importStaff(goodRows, { id: userId, role }));
      else if (p.entity === "courses") ({ successRows, errors: handlerErrors, createdIds } = await importCourses(goodRows));
      else ({ successRows, errors: handlerErrors } = await importQuestions({ id: userId, role }, keep.map((k) => ({ line: k.line, r: k.r }))));
    }
    // The older importers number rows within the list they were given; map those back to file lines (the A37 importers already use file lines).
    const remap = ["students", "results", "staff", "courses"].includes(p.entity);
    for (const h of handlerErrors) errors.push({ row: remap ? keep[h.row - 1]?.line ?? h.row : h.row, error: h.error, message: h.error });
    errors.sort((a, b) => a.row - b.row);

    const data = { importType: p.entity, fileName: typeof fileName === "string" ? fileName.slice(0, 255) : "upload.csv", importedBy: userId, totalRows: p.raw.length, successRows, errorRows: p.raw.length - successRows, status: "completed", errorLog: errors.length ? JSON.stringify(errors) : null, completedAt: new Date() };
    const session = approvalSessionId ? await prisma.dataImportSession.update({ where: { id: approvalSessionId }, data }) : await prisma.dataImportSession.create({ data });
    const failed: Outcome[] = errors.map((e) => ({ line: e.row, problem: e.error, raw: p.raw[e.row - 2] ?? {} }));
    await recordOutcome({ id: userId }, { sessionId: session.id, entity: p.entity, policy, sensitive: isSensitive(p.entity), headers: p.headers, failed, createdIds, changes: userChanges, approval }).catch(() => undefined);
    await prisma.auditLog.create({ data: { userId, action: "DATA_IMPORTED", entityType: "DataImportSession", entityId: session.id, metadata: { importType: p.entity, totalRows: p.raw.length, successRows, skipped: p.raw.length - successRows, policy, approvedBy: approval?.approvedById ?? null, roleChanges: changes.filter((c) => !errors.some((e) => e.row === c.line)).slice(0, 50) } } }).catch(() => undefined);

    res.json({ sessionId: session.id, totalRows: p.raw.length, successRows, errorRows: p.raw.length - successRows, errors: errors.slice(0, 50), errorsCsv: errors.length ? `/data-import/sessions/${session.id}/errors.csv` : null, resumeCsv: errors.length ? `/registry-data37/sessions/${session.id}/resume.csv` : null });
  } catch (e) { fail(res, e); }
});

// GET /api/data-import/sessions/:id/errors.csv — every skipped or failed row with its reason (A19)
router.get("/sessions/:id/errors.csv", requireAuth, async (req: Request, res: Response) => {
  const s = await prisma.dataImportSession.findUnique({ where: { id: req.params.id } });
  if (!s) return res.status(404).json({ message: "Session not found" });
  if (!mayImport(await roleOf(req), s.importType as Entity)) return res.status(403).json({ message: "Your role cannot see this import" });
  const list: { row: number; error: string }[] = s.errorLog ? JSON.parse(s.errorLog) : [];
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="import-errors-${s.id}.csv"`);
  res.send(toCsv([["File line", "Problem"], ...list.map((e) => [e.row, e.error])]));
});

// GET /api/data-import/sessions — list import sessions
router.get("/sessions", requireAuth, async (req: Request, res: Response) => {
  const user = await prisma.user.findUnique({ where: { id: (req as any).user?.id || "" }, select: { role: true } });
  const allowed = ENTITY_LIST.filter((e) => mayImport(user?.role ?? "", e)); // A19: a role sees only the import types it may run
  if (!allowed.length) return res.status(403).json({ message: "Your role cannot view import sessions" });
  
  try {
    const sessions = await prisma.dataImportSession.findMany({
      where: { importType: { in: allowed } },
      include: { importedByUser: { select: { email: true } } },
      orderBy: { createdAt: "desc" },
      take: 20
    });
    res.json(sessions);
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch sessions" });
  }
});

// GET /api/data-import/sessions/:id — view session details
router.get("/sessions/:id", requireAuth, async (req: Request, res: Response) => {
  const user = await prisma.user.findUnique({ where: { id: (req as any).user?.id || "" }, select: { role: true } });
  try {
    const session = await prisma.dataImportSession.findUnique({
      where: { id: req.params.id },
      include: { importedByUser: { select: { email: true } } }
    });
    if (!session) return res.status(404).json({ message: "Session not found" });
    if (!mayImport(user?.role ?? "", session.importType as Entity)) return res.status(403).json({ message: "Your role cannot see this import" }); // A19
    
    // Parse error log
    const errorLog = session.errorLog ? JSON.parse(session.errorLog) : [];
    res.json({ ...session, errorLog });
  } catch (error) {
    res.status(500).json({ message: "Failed to fetch session" });
  }
});

// =========================================================================
// HELPERS
// =========================================================================

function getExpectedFields(importType: string): string[] {
  const templates: any = {
    results: ["studentEmail", "assessmentId", "score", "totalMarks", "gradedDate"],
    staff: ["email", "firstName", "lastName", "role", "department"],
    courses: ["title", "unitCode", "trainerEmail", "description"],
    students: ["admissionNumber", "studentNumber", "email", "firstName", "lastName", "programmeSlug", "enrollmentYear", "studyMode"],
  };
  return templates[importType] || [];
}

function parseCsv(csvText: string): Record<string, string>[] {
  const rows = parse(csvText, { columns: true, bom: true, skip_empty_lines: true, trim: true, max_record_size: 20_000 }) as Record<string, string>[];
  if (rows.length && Object.keys(rows[0]).some((header) => !header || header.length > 100)) throw new Error("CSV contains an invalid column name");
  return rows;
}

async function importStudents(rows: any[]) {
  let successRows = 0;
  const errors: { row: number; error: string }[] = [];
  const createdIds: { type: string; id: string }[] = []; // A37 DATA020
  
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    try {
      const programme = await prisma.programme.findUnique({ where: { slug: row.programmeSlug } });
      if (!programme) throw new Error("Programme not found");
      
      const user = await prisma.user.findUnique({ where: { email: row.email } });
      if (!user || user.role !== "STUDENT") throw new Error("A student account must exist before importing its academic record");
      const student = await prisma.student.create({
        data: {
          admissionNumber: row.admissionNumber,
          studentNumber: row.studentNumber || row.admissionNumber,
          fullName: `${row.firstName} ${row.lastName}`.trim(),
          userId: user.id,
          programmeId: programme.id,
          intake: String(row.enrollmentYear || new Date().getFullYear()),
          studyMode: row.studyMode || "FULL_TIME",
        }
      });
      createdIds.push({ type: "student", id: student.id });
      successRows++;
    } catch (error: any) {
      errors.push({ row: i + 1, error: error.message });
    }
  }
  return { successRows, errors, createdIds };
}

async function importResults(rows: any[]) {
  let successRows = 0;
  const errors = [];
  
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    try {
      const student = await prisma.student.findFirst({
        where: { user: { email: row.studentEmail } }
      });
      if (!student) throw new Error("Student not found");
      
      const assessment = await prisma.assessment.findUnique({
        where: { id: row.assessmentId }
      });
      if (!assessment) throw new Error("Assessment not found");
      
      const submission = await prisma.submission.findFirst({
        where: {
          assessmentId: row.assessmentId,
          studentUserId: student.userId
        }
      });
      
      if (!submission) throw new Error("No submission exists for this student and assessment; imports do not fabricate assessed work");
      const score = Number(row.score);
      if (!Number.isFinite(score) || score < 0 || score > assessment.totalMarks) throw new Error("Score must be between zero and the assessment maximum");
      await prisma.submission.update({
        where: { id: submission.id },
        data: { score, gradedAt: row.gradedDate ? new Date(row.gradedDate) : new Date() }
      });
      successRows++;
    } catch (error: any) {
      errors.push({ row: i + 1, error: error.message });
    }
  }
  return { successRows, errors };
}

async function importStaff(rows: any[], actor: { id: string; role: string }) {
  await assertBusinessRecordAccess(actor as never, "hr_personnel", { write: true }); // B4: defence in depth for any other caller
  let successRows = 0;
  const errors = [];
  
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    try {
      const user = await prisma.user.findUnique({ where: { email: row.email } });
      if (!user) throw new Error("Create and verify the account before importing staff records");
      const allowedRoles = ["TRAINER", "REGISTRAR", "FINANCE_OFFICER", "ACCOUNTANT", "LIBRARIAN", "QA_OFFICER", "HR_OFFICER", "ICT_ADMIN", "PROGRAMME_COORDINATOR", "ATTACHMENT_OFFICER", "ADMISSIONS_OFFICER", "EXAMINATION_OFFICER"];
      if (!allowedRoles.includes(row.role)) throw new Error("Staff import role is not allowed");
      if (user.role !== row.role) await prisma.user.update({ where: { id: user.id }, data: { role: row.role as any } });
      await prisma.staffProfile.upsert({
        where: { userId: user.id },
        create: { userId: user.id, fullName: `${row.firstName} ${row.lastName}`.trim(), department: row.department || null, title: row.title || null },
        update: { fullName: `${row.firstName} ${row.lastName}`.trim(), department: row.department || null, title: row.title || null },
      });
      successRows++;
    } catch (error: any) {
      errors.push({ row: i + 1, error: error.message });
    }
  }
  return { successRows, errors };
}

async function importCourses(rows: any[]) {
  let successRows = 0;
  const errors: { row: number; error: string }[] = [];
  const createdIds: { type: string; id: string }[] = []; // A37 DATA020
  
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    try {
      const unit = await prisma.unit.findFirst({ where: { code: row.unitCode || row.unitSlug } });
      if (!unit) throw new Error("Unit not found");
      
      const trainer = await prisma.trainer.findFirst({
        where: { user: { email: row.trainerEmail } }
      });
      if (!trainer) throw new Error("Trainer account not found");
      
      const course = await prisma.course.create({
        data: {
          unitId: unit.id,
          trainerId: trainer.id,
          title: row.title,
          description: row.description
        }
      });
      createdIds.push({ type: "course", id: course.id });
      successRows++;
    } catch (error: any) {
      errors.push({ row: i + 1, error: error.message });
    }
  }
  return { successRows, errors, createdIds };
}

export default router;
