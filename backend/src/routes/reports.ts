import { Router } from "express";
import { z } from "zod/v3";
import { prisma } from "../lib/prisma.js";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { REPORT_ROLES } from "../lib/access.js";
import { isInstitutionEntity, runSavedReport, INSTITUTION_ENTITIES } from "../lib/report-runner.js";
import { NEW_INSTITUTION_ENTITIES, entityRoleProblem } from "../lib/institution-report-rules.js"; // A27
import { parseEntity, parseTemplateFilters } from "../lib/report-rules.js"; // A17
import { reportAccessProblem } from "../lib/report-service.js"; // A17

export const reportsRouter = Router();

// ---------------------------------------------------------------------------
// AD035 — report builder: a saved report definition (which entity, which
// filters) that can be run on demand, returning real data for that
// entity — not a static mockup of what a report "would" look like.
// ---------------------------------------------------------------------------
const reportSchema = z.object({
  name: z.string().min(2),
  entity: z.enum(["students", "finance", "compliance", "research", ...NEW_INSTITUTION_ENTITIES]),
  filters: z.record(z.any()).optional(),
});

reportsRouter.post(
  "/",
  requireAuth,
  requireRole("PRINCIPAL", "REGISTRAR", "FINANCE_OFFICER", "QA_OFFICER", "SUPER_ADMIN"),
  async (req: AuthedRequest, res) => {
    const parsed = reportSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: "Provide name and entity." });
    const denied = entityRoleProblem(parsed.data.entity, req.user!.role, true);
    if (denied) return res.status(403).json({ message: denied });
    const report = await prisma.savedReport.create({
      data: { ...parsed.data, createdById: req.user!.id },
    });
    res.status(201).json(report);
  },
);

// A17: every signed-in user, students included, could list every saved report. Report roles see the institution reports;
// anyone sees only their own course templates.
reportsRouter.get("/", requireAuth, async (req: AuthedRequest, res) => {
  const isReportRole = REPORT_ROLES.includes(req.user!.role);
  const reports = await prisma.savedReport.findMany({
    where: isReportRole
      ? {
          OR: [
            {
              entity: {
                in: [...INSTITUTION_ENTITIES].filter(
                  (e) => !entityRoleProblem(e, req.user!.role, true),
                ),
              },
            },
            { createdById: req.user!.id },
          ],
        }
      : { createdById: req.user!.id },
    orderBy: { createdAt: "desc" },
  });
  res.json(reports);
});

// Runs a saved report's entity query for real, right now — the only
// "execution" this system performs; nothing here is scheduled to run
// unattended (batch 70: the scheduled-reports job in lib/reminder-jobs.ts now notifies subscribers).
reportsRouter.get(
  "/:id/run",
  requireAuth,
  requireRole(...REPORT_ROLES),
  async (req: AuthedRequest, res) => {
    const report = await prisma.savedReport.findUnique({ where: { id: req.params.id } });
    if (!report) return res.status(404).json({ message: "Report not found." });

    if (parseEntity(report.entity))
      return res
        .status(400)
        .json({ message: "Course reports run from /api/course-reports/templates/:id/run." });
    if (!isInstitutionEntity(report.entity))
      return res.status(400).json({ message: "This report type cannot be run." });
    const denied = entityRoleProblem(report.entity, req.user!.role, true);
    if (denied) return res.status(403).json({ message: denied });
    const data = await runSavedReport(report.entity, report.filters); // A17: saved filters are applied

    await prisma.scheduledReportSubscription.updateMany({
      where: { reportId: report.id },
      data: { lastRunAt: new Date() },
    });

    res.json({ report: { name: report.name, entity: report.entity }, rowCount: data.length, data });
  },
);

// ---------------------------------------------------------------------------
// AD036 — "scheduled" reports. Honest about the limit here: this sandbox
// has no cron/scheduler (the same limitation already documented for
// FN020's payment reminders), so a subscription only records who wants a
// report and how often — it is never claimed to fire automatically. A
// real deployment would put GET /:id/run above behind an actual
// scheduler using this table's rows as its configuration.
// ---------------------------------------------------------------------------
const subscriptionSchema = z.object({
  reportId: z.string(),
  frequency: z.enum(["daily", "weekly", "monthly"]),
});

// A17 (RPT029/RPT038): a subscription needed no role and no existing report, so a student could subscribe to a report they
// could never open (the job skipped them silently) and duplicates piled up. Now the report must exist, the subscriber must
// be allowed to run it, and one person has one subscription per report (a second request changes the frequency).
reportsRouter.post("/subscriptions", requireAuth, async (req: AuthedRequest, res) => {
  const parsed = subscriptionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ message: "Provide reportId and frequency." });
  const report = await prisma.savedReport.findUnique({ where: { id: parsed.data.reportId } });
  if (!report) return res.status(404).json({ message: "Report not found." });
  const key = parseEntity(report.entity);
  if (key) {
    const f = parseTemplateFilters(report.filters);
    if (report.createdById !== req.user!.id || !f)
      return res.status(404).json({ message: "Report not found." });
    const denied = await reportAccessProblem(req.user!, f.courseId, key);
    if (denied) return res.status(denied.status).json({ message: denied.message });
  } else if (
    !REPORT_ROLES.includes(req.user!.role) ||
    entityRoleProblem(report.entity, req.user!.role, true)
  ) {
    return res.status(403).json({ message: "Your role cannot subscribe to this report." });
  }
  const existing = await prisma.scheduledReportSubscription.findFirst({
    where: { reportId: report.id, recipientId: req.user!.id },
  });
  const subscription = existing
    ? await prisma.scheduledReportSubscription.update({
        where: { id: existing.id },
        data: { frequency: parsed.data.frequency },
      })
    : await prisma.scheduledReportSubscription.create({
        data: { ...parsed.data, recipientId: req.user!.id },
      });
  res.status(existing ? 200 : 201).json(subscription);
});

reportsRouter.delete("/subscriptions/:id", requireAuth, async (req: AuthedRequest, res) => {
  const sub = await prisma.scheduledReportSubscription.findUnique({ where: { id: req.params.id } });
  if (!sub || sub.recipientId !== req.user!.id)
    return res.status(404).json({ message: "Subscription not found." });
  await prisma.scheduledReportSubscription.delete({ where: { id: sub.id } });
  res.json({ ok: true });
});

// A28 RPT038 — says plainly whether subscriptions are delivered: they are only if the daily scheduler is on.
reportsRouter.get("/subscriptions/status", requireAuth, async (req: AuthedRequest, res) => {
  const enabled = process.env.REMINDER_SCHEDULER_ENABLED === "true";
  const mine = await prisma.scheduledReportSubscription.findMany({
    where: { recipientId: req.user!.id },
    select: { lastRunAt: true },
  });
  const last =
    mine
      .map((m) => m.lastRunAt)
      .filter((d): d is Date => !!d)
      .sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
  res.json({
    schedulerEnabled: enabled,
    deliveryHourUtc: Math.min(23, Math.max(0, Number(process.env.REMINDER_HOUR_UTC ?? 6) || 6)),
    mySubscriptions: mine.length,
    lastDeliveredAt: last,
    message: enabled
      ? "Subscribed reports are delivered as an in-app notification once a day (a notice with the row count; open Reports to view the data)."
      : "The daily scheduler is OFF (REMINDER_SCHEDULER_ENABLED is not 'true'): subscriptions are recorded but nothing is delivered until it is turned on.",
  });
});

reportsRouter.get("/subscriptions/mine", requireAuth, async (req: AuthedRequest, res) => {
  const subscriptions = await prisma.scheduledReportSubscription.findMany({
    where: { recipientId: req.user!.id },
    include: { report: { select: { name: true, entity: true } } },
  });
  res.json(subscriptions);
});
