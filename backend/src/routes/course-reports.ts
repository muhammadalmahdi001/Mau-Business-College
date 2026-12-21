// A17 — course reports (ANA001-004, 006, 008, 013-017, 023, 025, 027, 034, 036; RPT002-006, 009, 010, 013-016, 033, 034, 039).
// Service: lib/report-service.ts; rules: lib/report-rules.ts. Mounted at /api/course-reports.
import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, AuthedRequest } from "../middleware/auth.js";
import { sendCsv } from "../lib/csv-export.js";
import { recordDataExport } from "../lib/security-audit-service.js";
import { reportAccessProblem, reportCsv, runCourseReport } from "../lib/report-service.js";
import {
  REPORT_CATALOGUE,
  SENSITIVE_KEYS,
  courseEntity,
  isCourseReportKey,
  maySeeSensitive,
  mayRunCourseReports,
  parseEntity,
  parseTemplateFilters,
} from "../lib/report-rules.js";

export const courseReportsRouter = Router();

const querySchema = z.object({
  courseId: z.string().min(1),
  anonymise: z.enum(["1", "true", "0", "false"]).optional(),
  days: z.coerce.number().int().min(1).max(365).optional(),
  format: z.enum(["json", "csv"]).optional(),
});

// ANA036 — the catalogue shows only the reports this role may run.
courseReportsRouter.get("/catalogue", requireAuth, (req: AuthedRequest, res) => {
  if (!mayRunCourseReports(req.user!.role))
    return res.status(403).json({ message: "Your role cannot run course reports." });
  const sensitiveOk = maySeeSensitive(req.user!.role);
  res.json(REPORT_CATALOGUE.filter((r) => sensitiveOk || !SENSITIVE_KEYS.includes(r.key)));
});

// RPT034 — a template is a saved report: which report, which course, whether it is anonymised.
const templateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  key: z.string(),
  courseId: z.string().min(1),
  anonymise: z.boolean().optional(),
  days: z.number().int().min(1).max(365).optional(),
});

courseReportsRouter.post("/templates", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = templateSchema.safeParse(req.body);
  if (!parsed.success || !isCourseReportKey(parsed.data.key))
    return res.status(400).json({ message: "Give the template a name, a report and a course." });
  const denied = await reportAccessProblem(req.user!, parsed.data.courseId, parsed.data.key);
  if (denied) return res.status(denied.status).json({ message: denied.message });
  const own = await prisma.savedReport.count({ where: { createdById: req.user!.id } });
  if (own >= 100)
    return res
      .status(409)
      .json({ message: "You already have 100 saved reports. Delete some first." });
  const report = await prisma.savedReport.create({
    data: {
      name: parsed.data.name,
      entity: courseEntity(parsed.data.key),
      createdById: req.user!.id,
      filters: {
        courseId: parsed.data.courseId,
        anonymise: parsed.data.anonymise === true,
        days: parsed.data.days ?? null,
      },
    },
  });
  res.status(201).json(report);
});

courseReportsRouter.get("/templates", requireAuth, async (req: AuthedRequest, res) => {
  const rows = await prisma.savedReport.findMany({
    where: { createdById: req.user!.id, entity: { startsWith: "course:" } },
    orderBy: { createdAt: "desc" },
    include: { subscriptions: { select: { id: true, frequency: true, lastRunAt: true } } },
  });
  res.json(rows);
});

courseReportsRouter.delete("/templates/:id", requireAuth, async (req: AuthedRequest, res) => {
  const row = await prisma.savedReport.findUnique({ where: { id: req.params.id } });
  if (!row || row.createdById !== req.user!.id || !parseEntity(row.entity))
    return res.status(404).json({ message: "Template not found." });
  await prisma.$transaction([
    prisma.scheduledReportSubscription.deleteMany({ where: { reportId: row.id } }),
    prisma.savedReport.delete({ where: { id: row.id } }),
  ]);
  res.json({ ok: true });
});

courseReportsRouter.get("/templates/:id/run", requireAuth, async (req: AuthedRequest, res) => {
  const row = await prisma.savedReport.findUnique({ where: { id: req.params.id } });
  const key = row ? parseEntity(row.entity) : null;
  const f = row ? parseTemplateFilters(row.filters) : null;
  if (!row || !key || !f) return res.status(404).json({ message: "Template not found." });
  if (row.createdById !== req.user!.id)
    return res.status(404).json({ message: "Template not found." });
  return deliver(req, res, key, f.courseId, f.anonymise, f.days, req.query.format === "csv");
});

// The report itself. ANA034 / RPT033 — format=csv downloads it.
courseReportsRouter.get("/:key", requireAuth, async (req: AuthedRequest, res) => {
  if (!isCourseReportKey(req.params.key))
    return res.status(404).json({ message: "Unknown report." });
  const q = querySchema.safeParse(req.query);
  if (!q.success) return res.status(400).json({ message: "Choose a course." });
  const anonymise = q.data.anonymise === "1" || q.data.anonymise === "true";
  return deliver(
    req,
    res,
    req.params.key,
    q.data.courseId,
    anonymise,
    q.data.days ?? null,
    q.data.format === "csv",
  );
});

async function deliver(
  req: AuthedRequest,
  res: import("express").Response,
  key: Parameters<typeof runCourseReport>[2],
  courseId: string,
  anonymise: boolean,
  days: number | null,
  csv: boolean,
) {
  const r = await runCourseReport(req.user!, courseId, key, { anonymise, days });
  if (!r.ok) return res.status(r.status).json({ message: r.message });
  if (csv) {
    // SEC025 — a download of personal data is logged; an anonymised file is not personal data.
    if (!r.anonymised)
      await recordDataExport(
        req.user!.id,
        `course-report:${key}`,
        r.out.rows.length,
        { courseId },
        req.ip,
      );
    return sendCsv(res, r.fileName, reportCsv(r));
  }
  return res.json({
    key: r.key,
    label: r.label,
    course: r.courseTitle,
    anonymised: r.anonymised,
    truncated: r.truncated,
    generatedAt: r.generatedAt,
    classSize: r.classSize,
    summary: r.out.summary,
    columns: r.out.columns,
    rows: r.out.rows,
  });
}
