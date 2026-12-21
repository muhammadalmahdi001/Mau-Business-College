// A33 EXM011,020,021,027,035,036,037,042,048 + ENR016 + GRD045 — mounted at /api/registry-exams.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date, OFFICE, TEACH, OVERSIGHT } from "./a33-route-kit.js";
import {
  approvePaperVersion,
  comparePaperVersions,
  createPaperVersion,
  exportApprovedPaper,
  listPaperVersions,
  withdrawPaperVersion,
} from "../lib/exam-paper-version-service.js";
import {
  assignInvigilator,
  invigilationCover,
  myInvigilation,
  releaseInvigilator,
} from "../lib/exam-invigilator-service.js";
import { identityRoll, identityStatus, recordIdentityCheck } from "../lib/exam-identity-service.js";
import { assignBlindCodes, revealBlindCodes } from "../lib/exam-blind-marking-service.js";
import {
  cancelReassessment,
  listReassessments,
  scheduleReassessment,
} from "../lib/exam-reassessment-slot-service.js";
import {
  decideSupplementary,
  listSupplementary,
  requestSupplementary,
  supplementaryFinalPercent,
} from "../lib/exam-supplementary-service.js";
import {
  excuseAbsence,
  listAbsences,
  recordAbsence,
  recordNoShows,
} from "../lib/exam-absence-service.js";
import { listDocuments, readDocument, storeDocument } from "../lib/exam-secure-document-service.js";
import { archiveAssessment, listArchives, verifyArchive } from "../lib/exam-archive-service.js";
import {
  grantTemporaryAccess,
  listTemporaryAccess,
  revokeTemporaryAccess,
} from "../lib/temporary-access-service.js";
import {
  compareSnapshots,
  listSnapshots,
  readSnapshot,
  takeSnapshot,
} from "../lib/gradebook-snapshot-service.js";

export const registryExamsRouter = Router();
const EXAM = [...OFFICE, "TRAINER", "PROGRAMME_COORDINATOR"] as const;
// EXM011
ep(
  registryExamsRouter,
  "post",
  "/assessments/:id/versions",
  EXAM,
  z.object({ label: z.string().max(80).nullish() }),
  async ({ id, body, actor }) => createPaperVersion(id, body.label ?? null, actor.id),
);
ep(
  registryExamsRouter,
  "get",
  "/assessments/:id/versions",
  [...EXAM, ...OVERSIGHT],
  null,
  async ({ id }) => listPaperVersions(id),
);
ep(
  registryExamsRouter,
  "post",
  "/versions/:id/approve",
  EXAM,
  null,
  async ({ id, actor }) => approvePaperVersion(id, actor.id),
  200,
);
ep(
  registryExamsRouter,
  "post",
  "/versions/:id/withdraw",
  OFFICE,
  null,
  async ({ id, actor }) => withdrawPaperVersion(id, actor.id),
  200,
);
ep(
  registryExamsRouter,
  "get",
  "/versions/:id/compare/:otherId",
  [...EXAM, ...OVERSIGHT],
  null,
  async ({ id, req }) => comparePaperVersions(id, String(req.params.otherId)),
);
ep(
  registryExamsRouter,
  "post",
  "/assessments/:id/export",
  EXAM,
  z.object({ exportRequestId: z.string() }),
  async ({ id, body, actor }) => exportApprovedPaper(id, body.exportRequestId, actor.id),
  200,
);
// EXM020
ep(
  registryExamsRouter,
  "post",
  "/assessments/:id/invigilators",
  OFFICE,
  z.object({ userId: z.string(), role: z.string(), venue: z.string().max(120).nullish() }),
  async ({ id, body, actor }) => assignInvigilator({ assessmentId: id, ...body }, actor.id),
);
ep(
  registryExamsRouter,
  "get",
  "/assessments/:id/invigilators",
  [...EXAM, ...OVERSIGHT],
  null,
  async ({ id }) => invigilationCover(id),
);
ep(
  registryExamsRouter,
  "post",
  "/assessments/:id/invigilators/:userId/release",
  OFFICE,
  null,
  async ({ id, req, actor }) => releaseInvigilator(id, String(req.params.userId), actor.id),
  200,
);
ep(registryExamsRouter, "get", "/invigilation/mine", STAFF_ROLES(), null, async ({ actor }) =>
  myInvigilation(actor.id),
);
// EXM021
ep(
  registryExamsRouter,
  "post",
  "/assessments/:id/identity",
  [...EXAM],
  z.object({
    studentId: z.string(),
    method: z.string(),
    result: z.string(),
    note: z.string().max(500).nullish(),
  }),
  async ({ id, body, actor }) => recordIdentityCheck({ assessmentId: id, ...body }, actor.id),
);
ep(
  registryExamsRouter,
  "get",
  "/assessments/:id/identity",
  [...EXAM, ...OVERSIGHT],
  null,
  async ({ id, q }) => (q("studentId") ? identityStatus(id, q("studentId")!) : identityRoll(id)),
);
// EXM027
ep(
  registryExamsRouter,
  "post",
  "/assessments/:id/blind/assign",
  EXAM,
  null,
  async ({ id, actor }) => assignBlindCodes(id, actor.id),
  200,
);
ep(
  registryExamsRouter,
  "post",
  "/assessments/:id/blind/reveal",
  EXAM,
  null,
  async ({ id, actor }) => revealBlindCodes(id, actor.id),
  200,
);
// EXM035
ep(
  registryExamsRouter,
  "post",
  "/assessments/:id/reassessments",
  OFFICE,
  z.object({
    studentId: z.string(),
    scheduledAt: date,
    venue: z.string().max(120).nullish(),
    reasonCode: z.string(),
  }),
  async ({ id, body, actor }) => scheduleReassessment({ assessmentId: id, ...body }, actor.id),
);
ep(registryExamsRouter, "get", "/reassessments", [...EXAM, ...OVERSIGHT], null, async ({ q }) =>
  listReassessments({ assessmentId: q("assessmentId"), studentId: q("studentId") }),
);
ep(
  registryExamsRouter,
  "post",
  "/reassessments/:id/cancel",
  OFFICE,
  null,
  async ({ id, actor }) => cancelReassessment(id, actor.id),
  200,
);
// EXM036
ep(
  registryExamsRouter,
  "post",
  "/assessments/:id/supplementary",
  OFFICE,
  z.object({
    studentId: z.string(),
    reasonCode: z.string(),
    markCapPercent: z.number().int().nullish(),
  }),
  async ({ id, body, actor }) =>
    requestSupplementary({ originalAssessmentId: id, ...body }, actor.id),
);
ep(registryExamsRouter, "get", "/supplementary", [...EXAM, ...OVERSIGHT], null, async ({ q }) =>
  listSupplementary({ status: q("status"), assessmentId: q("assessmentId") }),
);
ep(
  registryExamsRouter,
  "post",
  "/supplementary/:id/decide",
  OFFICE,
  z.object({ approve: z.boolean(), supplementaryAssessmentId: z.string().nullish() }),
  async ({ id, body, actor }) =>
    decideSupplementary(id, body.approve, body.supplementaryAssessmentId ?? null, actor.id),
  200,
);
ep(
  registryExamsRouter,
  "get",
  "/supplementary/:id/final",
  [...EXAM, ...OVERSIGHT],
  null,
  async ({ id }) => supplementaryFinalPercent(id),
);
// EXM037
ep(
  registryExamsRouter,
  "post",
  "/assessments/:id/absences",
  EXAM,
  z.object({
    studentId: z.string(),
    reasonCode: z.string(),
    evidence: z.string().max(500).nullish(),
  }),
  async ({ id, body, actor }) => recordAbsence({ assessmentId: id, ...body }, actor.id),
);
ep(
  registryExamsRouter,
  "post",
  "/assessments/:id/absences/no-shows",
  OFFICE,
  null,
  async ({ id, actor }) => recordNoShows(id, actor.id),
  200,
);
ep(
  registryExamsRouter,
  "get",
  "/assessments/:id/absences",
  [...EXAM, ...OVERSIGHT],
  null,
  async ({ id }) => listAbsences(id),
);
ep(
  registryExamsRouter,
  "post",
  "/absences/:id/excuse",
  OFFICE,
  z.object({ evidence: z.string().max(500) }),
  async ({ id, body, actor }) => excuseAbsence(id, body.evidence, actor.id),
  200,
);
// EXM042
ep(
  registryExamsRouter,
  "post",
  "/assessments/:id/documents",
  EXAM,
  z.object({ kind: z.string(), title: z.string().max(160), body: z.string().max(200_000) }),
  async ({ id, body, actor }) => storeDocument({ assessmentId: id, ...body }, actor.id),
);
ep(
  registryExamsRouter,
  "get",
  "/assessments/:id/documents",
  [...EXAM, ...OVERSIGHT],
  null,
  async ({ id }) => listDocuments(id),
);
ep(
  registryExamsRouter,
  "get",
  "/documents/:id",
  [...EXAM, "QA_OFFICER"],
  null,
  async ({ id, actor }) => readDocument(id, actor),
);
// EXM048
ep(
  registryExamsRouter,
  "post",
  "/assessments/:id/archive",
  OFFICE,
  z.object({ legalHoldUntil: date.nullish() }),
  async ({ id, body, actor }) => archiveAssessment(id, body.legalHoldUntil ?? null, actor.id),
);
ep(registryExamsRouter, "get", "/archives", [...OFFICE, ...OVERSIGHT], null, async () =>
  listArchives(),
);
ep(
  registryExamsRouter,
  "get",
  "/assessments/:id/archive/verify",
  [...OFFICE, ...OVERSIGHT],
  null,
  async ({ id }) => verifyArchive(id),
);
// ENR016
ep(
  registryExamsRouter,
  "post",
  "/temporary-access",
  OFFICE,
  z.object({
    userId: z.string(),
    courseId: z.string(),
    kind: z.string(),
    startsAt: date,
    endsAt: date,
  }),
  async ({ body, actor }) => grantTemporaryAccess(body, actor.id),
);
ep(
  registryExamsRouter,
  "get",
  "/temporary-access",
  [...OFFICE, ...OVERSIGHT],
  null,
  async ({ q }) =>
    listTemporaryAccess({
      courseId: q("courseId"),
      userId: q("userId"),
      activeOnly: q("active") === "1",
    }),
);
ep(
  registryExamsRouter,
  "post",
  "/temporary-access/:id/revoke",
  OFFICE,
  null,
  async ({ id, actor }) => revokeTemporaryAccess(id, actor.id),
  200,
);
// GRD045
ep(
  registryExamsRouter,
  "post",
  "/courses/:id/snapshots",
  [...OFFICE, "TRAINER"],
  z.object({ label: z.string().max(80) }),
  async ({ id, body, actor }) => takeSnapshot(id, body.label, actor.id),
);
ep(
  registryExamsRouter,
  "get",
  "/courses/:id/snapshots",
  [...OFFICE, ...OVERSIGHT, "TRAINER"],
  null,
  async ({ id }) => listSnapshots(id),
);
ep(registryExamsRouter, "get", "/snapshots/:id", [...OFFICE, ...OVERSIGHT], null, async ({ id }) =>
  readSnapshot(id),
);
ep(
  registryExamsRouter,
  "get",
  "/snapshots/:id/compare/:otherId",
  [...OFFICE, ...OVERSIGHT, "TRAINER"],
  null,
  async ({ id, req }) => compareSnapshots(id, String(req.params.otherId)),
);
function STAFF_ROLES() {
  return [...TEACH, ...OVERSIGHT] as const;
}
