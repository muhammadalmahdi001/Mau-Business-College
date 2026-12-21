// A33 ATT009, ATT018, ATT019 — mounted at /api/registry-attendance.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date, OFFICE, TEACH, OVERSIGHT, requireTeaches } from "./a33-route-kit.js";
import { prisma } from "../lib/prisma.js";
import { addEvidence, listEvidence } from "../lib/attendance-evidence-service.js";
import {
  reconciliationHistory,
  runReconciliation,
} from "../lib/attendance-reconciliation-service.js";
import {
  decideDispute,
  listDisputes,
  raiseDispute,
  takeForReview,
} from "../lib/attendance-dispute-service.js";

export const registryAttendanceRouter = Router();
const myStudentId = async (userId: string) =>
  (await prisma.student.findUnique({ where: { userId }, select: { id: true } }))?.id ?? null;
const evidence = z.object({
  courseId: z.string(),
  sessionDate: date,
  refType: z.string(),
  ref: z.string().max(1200),
  description: z.string().max(300).nullish(),
  correctionRequestId: z.string().nullish(),
  excuseRequestId: z.string().nullish(),
  disputeId: z.string().nullish(),
});
// ATT009
ep(
  registryAttendanceRouter,
  "post",
  "/evidence",
  TEACH,
  evidence.extend({ studentId: z.string() }),
  async ({ body, actor }) => {
    await requireTeaches(actor, body.courseId);
    return addEvidence(body, actor.id);
  },
);
ep(
  registryAttendanceRouter,
  "post",
  "/evidence/mine",
  ["STUDENT"],
  evidence,
  async ({ body, actor }) => {
    const studentId = await myStudentId(actor.id);
    if (!studentId) throw Object.assign(new Error("No student record."), { status: 404 });
    return addEvidence({ ...body, studentId }, actor.id);
  },
);
ep(
  registryAttendanceRouter,
  "get",
  "/evidence",
  [...TEACH, ...OVERSIGHT],
  null,
  async ({ q, actor }) => {
    const courseId = q("courseId");
    if (courseId)
      await requireTeaches(actor, courseId).catch((e) => {
        if (!(OVERSIGHT as readonly string[]).includes(actor.role)) throw e;
      });
    return listEvidence({
      correctionRequestId: q("correctionRequestId"),
      excuseRequestId: q("excuseRequestId"),
      disputeId: q("disputeId"),
      courseId,
      studentId: q("studentId"),
    });
  },
);
// ATT018
ep(
  registryAttendanceRouter,
  "post",
  "/reconcile",
  [...TEACH, "QA_OFFICER"],
  z.object({ courseId: z.string(), from: date, to: date }),
  async ({ body, actor }) => {
    if (actor.role !== "QA_OFFICER") await requireTeaches(actor, body.courseId);
    return runReconciliation(body.courseId, body.from, body.to, actor.id);
  },
);
ep(
  registryAttendanceRouter,
  "get",
  "/reconcile/history",
  [...TEACH, ...OVERSIGHT],
  null,
  async ({ q }) => {
    const c = q("courseId");
    if (!c) throw Object.assign(new Error("Give a course."), { status: 400 });
    return reconciliationHistory(c);
  },
);
// ATT019
ep(
  registryAttendanceRouter,
  "post",
  "/disputes/mine",
  ["STUDENT"],
  z.object({
    courseId: z.string(),
    sessionDate: date,
    reason: z.string().max(1000),
    correctionRequestId: z.string().nullish(),
  }),
  async ({ body, actor }) => {
    const studentId = await myStudentId(actor.id);
    if (!studentId) throw Object.assign(new Error("No student record."), { status: 404 });
    return raiseDispute({ ...body, studentId }, actor.id);
  },
);
ep(registryAttendanceRouter, "get", "/disputes/mine", ["STUDENT"], null, async ({ actor }) =>
  listDisputes({ studentId: (await myStudentId(actor.id)) ?? "none" }),
);
ep(registryAttendanceRouter, "get", "/disputes", [...TEACH, ...OVERSIGHT], null, async ({ q }) =>
  listDisputes({ status: q("status"), courseId: q("courseId") }),
);
ep(
  registryAttendanceRouter,
  "post",
  "/disputes/:id/review",
  [...OFFICE, "TRAINER"],
  null,
  async ({ id, actor }) => takeForReview(id, actor.id),
  200,
);
ep(
  registryAttendanceRouter,
  "post",
  "/disputes/:id/decide",
  [...OFFICE, "TRAINER"],
  z.object({
    outcome: z.enum(["upheld", "dismissed"]),
    toStatus: z.string().nullish(),
    note: z.string().max(500),
  }),
  async ({ id, body, actor }) =>
    decideDispute(id, body.outcome, body.toStatus ?? null, body.note, actor),
  200,
);
