// A32 CER — mounted at /api/certificate-ops.
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { prisma } from "../lib/prisma.js";
import { canTeachCourse } from "../lib/course-access.js";
import {
  archiveTemplate,
  createTemplate,
  listTemplates,
  setDefault,
  updateTemplate,
} from "../lib/certificate-template-service.js";
import { evaluateEligibility, getRule, setRule } from "../lib/certificate-eligibility-service.js";
import {
  decideIssueRequest,
  getCertPolicy,
  listIssueRequests,
  saveCertPolicy,
} from "../lib/certificate-issuance-gate-service.js";
import { certificateTrail } from "../lib/certificate-event-service.js";
import { buildCertificate } from "../lib/certificate-document-service.js";
import { exportCertificates } from "../lib/certificate-export-service.js";
import { listCriteria, removeCriteria, setCriteria } from "../lib/badge-criteria-service.js";
import { evidenceFor, myEvidence, recordEvidence } from "../lib/badge-evidence-service.js";

function sendError(res: any, err: unknown) {
  const status = (err as { status?: number }).status ?? 500;
  res
    .status(status)
    .json({
      message: status === 500 ? "Something went wrong on our side." : (err as Error).message,
    });
}
const wrap =
  (fn: (req: AuthedRequest, res: any) => Promise<unknown>) =>
  async (req: AuthedRequest, res: any) => {
    try {
      await fn(req, res);
    } catch (e) {
      sendError(res, e);
    }
  };
const bad = (res: any, m: string) => res.status(400).json({ message: m });
const actorOf = (r: AuthedRequest) => ({ id: r.user!.id, role: r.user!.role });
const OFFICE = ["REGISTRAR", "SUPER_ADMIN", "PRINCIPAL"] as const;
const TEACH = [...OFFICE, "TRAINER", "PROGRAMME_COORDINATOR"] as const;
const maybeDate = z
  .string()
  .datetime()
  .optional()
  .transform((v) => (v ? new Date(v) : undefined));

export const certificateOpsRouter = Router();
// CER005
certificateOpsRouter.get(
  "/templates",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER"),
  wrap(async (req, res) => res.json(await listTemplates(req.query.archived === "1"))),
);
certificateOpsRouter.post(
  "/templates",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z
      .object({
        name: z.string(),
        kind: z.string().optional(),
        bodyText: z.string(),
        footerText: z.string().max(300).nullish(),
        signatoryName: z.string().max(100).nullish(),
        signatoryTitle: z.string().max(100).nullish(),
        isDefault: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the template.");
    res.status(201).json(await createTemplate(p.data, req.user!.id));
  }),
);
certificateOpsRouter.patch(
  "/templates/:id",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z
      .object({
        name: z.string().optional(),
        bodyText: z.string().optional(),
        footerText: z.string().max(300).nullish(),
        signatoryName: z.string().max(100).nullish(),
        signatoryTitle: z.string().max(100).nullish(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Check the template fields.");
    res.json(await updateTemplate(String(req.params.id), p.data, req.user!.id));
  }),
);
certificateOpsRouter.post(
  "/templates/:id/default",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => res.json(await setDefault(String(req.params.id), req.user!.id))),
);
certificateOpsRouter.delete(
  "/templates/:id",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => res.json(await archiveTemplate(String(req.params.id), req.user!.id))),
);
// CER006
certificateOpsRouter.get(
  "/rules/:courseId",
  requireAuth,
  requireRole(...TEACH, "QA_OFFICER"),
  wrap(async (req, res) => res.json(await getRule(String(req.params.courseId)))),
);
certificateOpsRouter.put(
  "/rules/:courseId",
  requireAuth,
  requireRole(...OFFICE, "PROGRAMME_COORDINATOR"),
  wrap(async (req, res) => {
    const p = z
      .object({
        requireCompletion: z.boolean().optional(),
        minGradePercent: z.number().int().nullable().optional(),
        minAttendancePercent: z.number().int().nullable().optional(),
        blockOnHold: z.boolean().optional(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Check the rule values.");
    res.json(await setRule(String(req.params.courseId), p.data, req.user!.id));
  }),
);
certificateOpsRouter.get(
  "/eligibility/:courseId/:studentId",
  requireAuth,
  requireRole(...TEACH),
  wrap(async (req, res) => {
    if (
      !OFFICE.includes(req.user!.role as never) &&
      !(await canTeachCourse(actorOf(req), String(req.params.courseId)))
    )
      return res.status(403).json({ message: "You don't teach this course." });
    res.json(await evaluateEligibility(String(req.params.studentId), String(req.params.courseId)));
  }),
);
// CER025 / CER001
certificateOpsRouter.get(
  "/policy",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER"),
  wrap(async (_q, res) => res.json(await getCertPolicy())),
);
certificateOpsRouter.put(
  "/policy",
  requireAuth,
  requireRole("SUPER_ADMIN", "PRINCIPAL"),
  wrap(async (req, res) => res.json(await saveCertPolicy(req.body, req.user!.id))),
);
certificateOpsRouter.get(
  "/issue-requests",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER"),
  wrap(async (req, res) =>
    res.json(await listIssueRequests(req.query.status ? String(req.query.status) : undefined)),
  ),
);
certificateOpsRouter.post(
  "/issue-requests/:id/decide",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => {
    const p = z
      .object({ approve: z.boolean(), note: z.string().max(500).nullish() })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Say approve or refuse.");
    res.json(
      await decideIssueRequest(
        String(req.params.id),
        p.data.approve,
        p.data.note ?? null,
        actorOf(req),
      ),
    );
  }),
);
// CER022
certificateOpsRouter.get(
  "/trail",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) =>
    res.json(
      await certificateTrail({
        certificateId: req.query.certificateId ? String(req.query.certificateId) : undefined,
        courseId: req.query.courseId ? String(req.query.courseId) : undefined,
        studentId: req.query.studentId ? String(req.query.studentId) : undefined,
      }),
    ),
  ),
);
// CER014 / CER016
certificateOpsRouter.get(
  "/download/:certificateId",
  requireAuth,
  wrap(async (req, res) => {
    const out = await buildCertificate(
      String(req.params.certificateId),
      actorOf(req),
      req.query.format === "txt" ? "txt" : "html",
    );
    res.setHeader("Content-Type", out.contentType);
    res.setHeader("Content-Disposition", `attachment; filename="${out.fileName}"`);
    res.send(out.content);
  }),
);
certificateOpsRouter.get(
  "/mine",
  requireAuth,
  requireRole("STUDENT"),
  wrap(async (req, res) => {
    const st = await prisma.student.findUnique({
      where: { userId: req.user!.id },
      select: { id: true },
    });
    if (!st) return res.json([]);
    const rows = await prisma.courseCertificate.findMany({
      where: { studentId: st.id, revoked: false },
      include: { course: { select: { title: true } } },
      orderBy: { issuedAt: "desc" },
      take: 100,
    });
    res.json(
      rows.map((r) => ({
        id: r.id,
        course: r.course.title,
        grade: r.grade,
        issuedAt: r.issuedAt,
        code: r.certificateCode,
      })),
    );
  }),
);
// CER023
certificateOpsRouter.get(
  "/export.csv",
  requireAuth,
  requireRole(...OFFICE, "AUDITOR", "QA_OFFICER"),
  wrap(async (req, res) => {
    const p = z
      .object({
        courseId: z.string().optional(),
        from: maybeDate,
        to: maybeDate,
        withdrawn: z.string().optional(),
      })
      .safeParse(req.query);
    if (!p.success) return bad(res, "Check the dates.");
    const out = await exportCertificates(
      {
        courseId: p.data.courseId,
        from: p.data.from,
        to: p.data.to,
        includeWithdrawn: p.data.withdrawn === "1",
      },
      req.user!.id,
    );
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="${out.fileName}"`);
    res.send(out.csv);
  }),
);
// CER019 / CER020
certificateOpsRouter.get(
  "/badge-criteria",
  requireAuth,
  requireRole(...TEACH, "QA_OFFICER"),
  wrap(async (_q, res) => res.json(await listCriteria())),
);
certificateOpsRouter.put(
  "/badge-criteria/:badgeId",
  requireAuth,
  requireRole(...OFFICE, "PROGRAMME_COORDINATOR"),
  wrap(async (req, res) => {
    const p = z
      .object({
        kind: z.string(),
        threshold: z.number().int().nullish(),
        courseId: z.string().nullish(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the criteria.");
    res.json(await setCriteria(String(req.params.badgeId), p.data, req.user!.id));
  }),
);
certificateOpsRouter.delete(
  "/badge-criteria/:badgeId",
  requireAuth,
  requireRole(...OFFICE, "PROGRAMME_COORDINATOR"),
  wrap(async (req, res) =>
    res.json(await removeCriteria(String(req.params.badgeId), req.user!.id)),
  ),
);
certificateOpsRouter.get(
  "/badge-evidence",
  requireAuth,
  requireRole(...TEACH, "QA_OFFICER"),
  wrap(async (req, res) => {
    if (!req.query.studentId) return bad(res, "Give a student.");
    res.json(
      await evidenceFor(
        String(req.query.studentId),
        req.query.badgeId ? String(req.query.badgeId) : undefined,
      ),
    );
  }),
);
certificateOpsRouter.get(
  "/badge-evidence/mine",
  requireAuth,
  requireRole("STUDENT"),
  wrap(async (req, res) => res.json(await myEvidence(req.user!.id))),
);
certificateOpsRouter.post(
  "/badge-evidence",
  requireAuth,
  requireRole(...TEACH),
  wrap(async (req, res) => {
    const p = z
      .object({
        studentId: z.string(),
        badgeId: z.string(),
        evidenceType: z.string(),
        reference: z.string().max(300),
        note: z.string().max(500).nullish(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the evidence record.");
    res.status(201).json(await recordEvidence(p.data, req.user!.id));
  }),
);
