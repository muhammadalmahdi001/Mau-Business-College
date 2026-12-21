// A32 ATT — mounted at /api/attendance-ops.
import { Router } from "express";
import { z } from "zod/v3";
import { requireAuth, requireRole, AuthedRequest } from "../middleware/auth.js";
import { prisma } from "../lib/prisma.js";
import { canTeachCourse } from "../lib/course-access.js";
import { getAttendancePolicy, saveAttendancePolicy } from "../lib/attendance-policy-service.js";
import { history } from "../lib/attendance-change-log-service.js";
import { viewLog, mayView, logView } from "../lib/attendance-view-log-service.js";
import { decideExcuse, listExcuses, requestExcuse } from "../lib/absence-excuse-service.js";
import {
  decideCorrection,
  listCorrections,
  requestCorrection,
} from "../lib/attendance-correction-service.js";
import { commitImport, previewImport } from "../lib/attendance-import-service.js";
import { runWarnings, warningHistory } from "../lib/attendance-warning-service.js";
import { kindBreakdown, listTags, tagSession } from "../lib/attendance-session-tag-service.js";
import { syncFromAssessment } from "../lib/assessment-attendance-service.js";
import {
  courseParticipation,
  myParticipation,
  recordParticipation,
} from "../lib/participation-service.js";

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
const day = z
  .string()
  .datetime()
  .transform((v) => new Date(v));
const OFFICE = ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"] as const;
const TEACH = [...OFFICE, "TRAINER", "PROGRAMME_COORDINATOR"] as const;
const OVERSIGHT = [...OFFICE, "QA_OFFICER", "AUDITOR", "DEPARTMENT_HEAD"] as const;
async function mayTeach(req: AuthedRequest, res: any, courseId: string) {
  if (OFFICE.includes(req.user!.role as never) || (await canTeachCourse(actorOf(req), courseId)))
    return true;
  res.status(403).json({ message: "You don't teach this course." });
  return false;
}
async function studentIdOf(userId: string) {
  return (await prisma.student.findUnique({ where: { userId }, select: { id: true } }))?.id ?? null;
}

export const attendanceOpsRouter = Router();
// ATT012
attendanceOpsRouter.get(
  "/policy",
  requireAuth,
  wrap(async (_q, res) => res.json(await getAttendancePolicy())),
);
attendanceOpsRouter.put(
  "/policy",
  requireAuth,
  requireRole(...OFFICE),
  wrap(async (req, res) => res.json(await saveAttendancePolicy(req.body, req.user!.id))),
);
// ATT010 / ATT020
attendanceOpsRouter.get(
  "/history",
  requireAuth,
  requireRole(...TEACH, ...OVERSIGHT),
  wrap(async (req, res) => {
    const courseId = req.query.courseId ? String(req.query.courseId) : undefined,
      studentId = req.query.studentId ? String(req.query.studentId) : undefined;
    if (!courseId && !studentId) return bad(res, "Give a course or a student.");
    if (
      courseId &&
      !OVERSIGHT.includes(req.user!.role as never) &&
      !(await canTeachCourse(actorOf(req), courseId))
    )
      return res.status(403).json({ message: "You don't teach this course." });
    if (courseId && !(await mayView(req.user!, courseId, studentId ?? null)))
      return res.status(403).json({ message: "You may not view this attendance." });
    if (courseId) await logView(req.user!, courseId, "history", studentId);
    res.json(await history({ courseId, studentId }));
  }),
);
attendanceOpsRouter.get(
  "/view-log",
  requireAuth,
  requireRole(...OFFICE, "QA_OFFICER", "AUDITOR"),
  wrap(async (req, res) =>
    res.json(
      await viewLog({
        courseId: req.query.courseId ? String(req.query.courseId) : undefined,
        userId: req.query.userId ? String(req.query.userId) : undefined,
        days: req.query.days ? Number(req.query.days) : undefined,
      }),
    ),
  ),
);
// ATT008
attendanceOpsRouter.get(
  "/excuses",
  requireAuth,
  requireRole(...TEACH, "QA_OFFICER"),
  wrap(async (req, res) =>
    res.json(
      await listExcuses({
        status: req.query.status ? String(req.query.status) : undefined,
        courseId: req.query.courseId ? String(req.query.courseId) : undefined,
      }),
    ),
  ),
);
attendanceOpsRouter.get(
  "/excuses/mine",
  requireAuth,
  requireRole("STUDENT"),
  wrap(async (req, res) =>
    res.json(await listExcuses({ studentId: (await studentIdOf(req.user!.id)) ?? "none" })),
  ),
);
attendanceOpsRouter.post(
  "/excuses",
  requireAuth,
  requireRole(...TEACH),
  wrap(async (req, res) => {
    const p = z
      .object({
        studentId: z.string(),
        courseId: z.string(),
        fromDate: day,
        toDate: day,
        reasonCode: z.string(),
        evidenceNote: z.string().max(1000),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the excuse form.");
    if (!(await mayTeach(req, res, p.data.courseId))) return;
    res.status(201).json(await requestExcuse(p.data, req.user!.id));
  }),
);
attendanceOpsRouter.post(
  "/excuses/mine",
  requireAuth,
  requireRole("STUDENT"),
  wrap(async (req, res) => {
    const p = z
      .object({
        courseId: z.string(),
        fromDate: day,
        toDate: day,
        reasonCode: z.string(),
        evidenceNote: z.string().max(1000),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the form.");
    const sid = await studentIdOf(req.user!.id);
    if (!sid) return res.status(404).json({ message: "No student record for this account." });
    res.status(201).json(await requestExcuse({ ...p.data, studentId: sid }, req.user!.id));
  }),
);
attendanceOpsRouter.post(
  "/excuses/:id/decide",
  requireAuth,
  requireRole(...TEACH),
  wrap(async (req, res) => {
    const p = z
      .object({ approve: z.boolean(), note: z.string().max(500).nullish() })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Say approve or refuse.");
    const ex = await prisma.absenceExcuse.findUnique({
      where: { id: String(req.params.id) },
      select: { courseId: true },
    });
    if (ex && !(await mayTeach(req, res, ex.courseId))) return;
    res.json(
      await decideExcuse(String(req.params.id), p.data.approve, p.data.note ?? null, req.user!.id),
    );
  }),
);
// ATT004 / ATT005
attendanceOpsRouter.get(
  "/corrections",
  requireAuth,
  requireRole(...TEACH, "QA_OFFICER"),
  wrap(async (req, res) =>
    res.json(
      await listCorrections({
        status: req.query.status ? String(req.query.status) : undefined,
        courseId: req.query.courseId ? String(req.query.courseId) : undefined,
      }),
    ),
  ),
);
attendanceOpsRouter.get(
  "/corrections/mine",
  requireAuth,
  requireRole("STUDENT"),
  wrap(async (req, res) =>
    res.json(await listCorrections({ studentId: (await studentIdOf(req.user!.id)) ?? "none" })),
  ),
);
attendanceOpsRouter.post(
  "/corrections",
  requireAuth,
  requireRole(...TEACH),
  wrap(async (req, res) => {
    const p = z
      .object({
        studentId: z.string(),
        courseId: z.string(),
        sessionDate: day,
        toStatus: z.string(),
        reason: z.string().max(1000),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the correction request.");
    if (!(await mayTeach(req, res, p.data.courseId))) return;
    res.status(201).json(await requestCorrection(p.data, req.user!.id));
  }),
);
attendanceOpsRouter.post(
  "/corrections/mine",
  requireAuth,
  requireRole("STUDENT"),
  wrap(async (req, res) => {
    const p = z
      .object({
        courseId: z.string(),
        sessionDate: day,
        toStatus: z.string(),
        reason: z.string().max(1000),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the form.");
    const sid = await studentIdOf(req.user!.id);
    if (!sid) return res.status(404).json({ message: "No student record for this account." });
    res.status(201).json(await requestCorrection({ ...p.data, studentId: sid }, req.user!.id));
  }),
);
attendanceOpsRouter.post(
  "/corrections/:id/decide",
  requireAuth,
  requireRole(...TEACH),
  wrap(async (req, res) => {
    const p = z
      .object({ approve: z.boolean(), note: z.string().max(500).nullish() })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Say approve or refuse.");
    res.json(
      await decideCorrection(
        String(req.params.id),
        p.data.approve,
        p.data.note ?? null,
        actorOf(req),
      ),
    );
  }),
);
// ATT003
attendanceOpsRouter.post(
  "/imports/preview",
  requireAuth,
  requireRole(...TEACH),
  wrap(async (req, res) => {
    const p = z
      .object({ courseId: z.string(), sessionDate: day, csv: z.string().min(10).max(200_000) })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Choose the course, the date and paste the CSV.");
    res
      .status(201)
      .json(await previewImport(p.data.courseId, p.data.sessionDate, p.data.csv, actorOf(req)));
  }),
);
attendanceOpsRouter.post(
  "/imports/:id/commit",
  requireAuth,
  requireRole(...TEACH),
  wrap(async (req, res) =>
    res.json(
      await commitImport(String(req.params.id), req.body?.allowPartial === true, actorOf(req)),
    ),
  ),
);
// ATT013
attendanceOpsRouter.post(
  "/warnings/run/:courseId",
  requireAuth,
  requireRole(...TEACH),
  wrap(async (req, res) => {
    if (!(await mayTeach(req, res, String(req.params.courseId)))) return;
    res.json(await runWarnings(String(req.params.courseId)));
  }),
);
attendanceOpsRouter.get(
  "/warnings/:courseId",
  requireAuth,
  requireRole(...TEACH, "QA_OFFICER"),
  wrap(async (req, res) => {
    if (!(await mayTeach(req, res, String(req.params.courseId)))) return;
    res.json(await warningHistory(String(req.params.courseId)));
  }),
);
// ATT021 / ATT022
attendanceOpsRouter.get(
  "/sessions/:courseId",
  requireAuth,
  requireRole(...TEACH, "QA_OFFICER"),
  wrap(async (req, res) => {
    if (!(await mayTeach(req, res, String(req.params.courseId)))) return;
    res.json({
      tags: await listTags(String(req.params.courseId)),
      breakdown: await kindBreakdown(String(req.params.courseId)),
    });
  }),
);
attendanceOpsRouter.post(
  "/sessions",
  requireAuth,
  requireRole(...TEACH),
  wrap(async (req, res) => {
    const p = z
      .object({
        courseId: z.string(),
        sessionDate: day,
        kind: z.string(),
        assessmentId: z.string().nullish(),
        title: z.string().max(120).nullish(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the session details.");
    if (!(await mayTeach(req, res, p.data.courseId))) return;
    res.status(201).json(await tagSession(p.data, req.user!.id));
  }),
);
attendanceOpsRouter.post(
  "/assessment-sync/:assessmentId",
  requireAuth,
  requireRole(...TEACH),
  wrap(async (req, res) => {
    const a = await prisma.assessment.findUnique({
      where: { id: String(req.params.assessmentId) },
      select: { courseId: true },
    });
    if (a && !(await mayTeach(req, res, a.courseId))) return;
    res.json(await syncFromAssessment(String(req.params.assessmentId), req.user!.id));
  }),
);
// ATT024
attendanceOpsRouter.get(
  "/participation/:courseId",
  requireAuth,
  requireRole(...TEACH, "QA_OFFICER"),
  wrap(async (req, res) => {
    if (!(await mayTeach(req, res, String(req.params.courseId)))) return;
    res.json(await courseParticipation(String(req.params.courseId)));
  }),
);
attendanceOpsRouter.get(
  "/participation/:courseId/mine",
  requireAuth,
  requireRole("STUDENT"),
  wrap(async (req, res) =>
    res.json(await myParticipation(req.user!.id, String(req.params.courseId))),
  ),
);
attendanceOpsRouter.post(
  "/participation",
  requireAuth,
  requireRole(...TEACH),
  wrap(async (req, res) => {
    const p = z
      .object({
        studentId: z.string(),
        courseId: z.string(),
        kind: z.string(),
        points: z.number().int(),
        note: z.string().max(300).nullish(),
      })
      .safeParse(req.body);
    if (!p.success) return bad(res, "Complete the participation record.");
    if (!(await mayTeach(req, res, p.data.courseId))) return;
    res.status(201).json(await recordParticipation(p.data, req.user!.id));
  }),
);
