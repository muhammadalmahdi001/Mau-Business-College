// A35 EXT001–EXT020 — mounted at /api/registry-ext. Examiner-facing endpoints are role EXTERNAL_EXAMINER only (and pass the live-appointment gate inside each service); office endpoints are role-gated here and re-checked inside the service.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date, OFFICE } from "./a33-route-kit.js";
import {
  listExaminers,
  provisionExaminer,
  reissueSetupLink,
} from "../lib/examiner-provisioning-service.js";
import {
  recordIdDocument,
  setVerificationRequired,
  unverifiedAppointments,
  verificationStatus,
  verifyIdentity,
} from "../lib/examiner-identity-service.js";
import { extendAppointment, myAccessWindows } from "../lib/examiner-access-window-service.js";
import { myCourses } from "../lib/examiner-course-visibility-service.js";
import { openPaperRestricted } from "../lib/examiner-paper-access-service.js";
import { getSample } from "../lib/examiner-sample-service.js";
import { gradeSampleReview } from "../lib/examiner-grade-review-service.js";
import { markingConsistency } from "../lib/examiner-marking-consistency-service.js";
import {
  evidenceForReview,
  evidenceReviewSummary,
  reviewEvidence,
} from "../lib/examiner-evidence-review-service.js";
import {
  discrepancyQueue,
  myDiscrepancies,
  reportDiscrepancy,
  respondToDiscrepancy,
} from "../lib/examiner-discrepancy-service.js";
import {
  acknowledgeReport,
  myReport,
  reportsForOffice,
  saveReportDraft,
  submitReport,
} from "../lib/examiner-report-service.js";
import { exportForExaminer } from "../lib/examiner-export-service.js";
import { expiringSoon, sweepExaminerExpiry } from "../lib/examiner-expiry-service.js";
import { examinerTrail, trailCsv, trailSummary } from "../lib/examiner-activity-trail-service.js";
import {
  acknowledge,
  currentTerms,
  myAckStatus,
  whoIsBehind,
} from "../lib/examiner-confidentiality-service.js";
import {
  conflictRegister,
  declareCourseConflict,
  liftConflict,
  myConflicts,
} from "../lib/examiner-conflict-service.js";
import { revocationImpact, revokedAppointments } from "../lib/examiner-revocation-service.js";
import { revoke } from "../lib/examiner-service.js";

export const registryExtRouter = Router();
const EXAM_OFFICE = [...OFFICE, "EXAMINATION_OFFICER", "QA_OFFICER"] as const;
const READERS = [...EXAM_OFFICE, "DEPUTY_PRINCIPAL", "AUDITOR"] as const;
const EXAMINER = ["EXTERNAL_EXAMINER"] as const;
// EXT001 provisioning
ep(
  registryExtRouter,
  "post",
  "/examiners",
  EXAM_OFFICE,
  z.object({
    email: z.string().email(),
    fullName: z.string().min(3).max(120),
    institution: z.string().max(160).nullish(),
  }),
  ({ body, actor }) => provisionExaminer(actor, body),
);
ep(registryExtRouter, "get", "/examiners", READERS, null, ({ actor }) => listExaminers(actor));
ep(
  registryExtRouter,
  "post",
  "/examiners/:id/setup-link",
  EXAM_OFFICE,
  z.object({}).passthrough(),
  ({ id, actor }) => reissueSetupLink(actor, id),
);
// EXT002 identity
ep(
  registryExtRouter,
  "post",
  "/appointments/:id/id-document",
  EXAM_OFFICE,
  z.object({ kind: z.string(), reference: z.string() }),
  ({ id, body, actor }) => recordIdDocument(actor, id, body.kind, body.reference),
);
ep(
  registryExtRouter,
  "post",
  "/appointments/:id/verify-identity",
  EXAM_OFFICE,
  z.object({}).passthrough(),
  ({ id, actor }) => verifyIdentity(actor, id),
);
ep(
  registryExtRouter,
  "get",
  "/appointments/:id/verification",
  [...EXAM_OFFICE, ...EXAMINER],
  null,
  ({ id, actor }) => verificationStatus(actor, id),
);
ep(
  registryExtRouter,
  "post",
  "/settings/require-verified-id",
  ["SUPER_ADMIN", "REGISTRAR", "PRINCIPAL"],
  z.object({ on: z.boolean() }),
  ({ body, actor }) => setVerificationRequired(actor, body.on),
  200,
);
ep(registryExtRouter, "get", "/appointments/unverified", EXAM_OFFICE, null, ({ actor }) =>
  unverifiedAppointments(actor),
);
// EXT003 window, EXT016 expiry
ep(registryExtRouter, "get", "/my/access-windows", EXAMINER, null, ({ actor }) =>
  myAccessWindows(actor),
);
ep(
  registryExtRouter,
  "post",
  "/appointments/:id/extend",
  EXAM_OFFICE,
  z.object({ newEnd: date, reason: z.string().min(10).max(500) }),
  ({ id, body, actor }) => extendAppointment(actor, id, body.newEnd, body.reason),
  200,
);
ep(registryExtRouter, "get", "/appointments/expiring", READERS, null, ({ actor, q }) =>
  expiringSoon(actor, Number(q("withinDays") ?? 30)),
);
ep(
  registryExtRouter,
  "post",
  "/sweeps/expiry",
  EXAM_OFFICE,
  z.object({}).passthrough(),
  () => sweepExaminerExpiry(),
  200,
);
// EXT004–EXT009 examiner reading
ep(registryExtRouter, "get", "/my/courses", EXAMINER, null, ({ actor }) => myCourses(actor));
ep(registryExtRouter, "get", "/assessments/:id/paper", EXAMINER, null, ({ id, actor }) =>
  openPaperRestricted(actor, id),
);
ep(registryExtRouter, "get", "/assessments/:id/sample", EXAMINER, null, ({ id, actor }) =>
  getSample(actor, id),
);
ep(
  registryExtRouter,
  "post",
  "/assessments/:id/sample/redraw",
  EXAMINER,
  z.object({}).passthrough(),
  ({ id, actor }) => getSample(actor, id, { reshuffle: true }),
  200,
);
ep(registryExtRouter, "get", "/assessments/:id/grade-review", EXAMINER, null, ({ id, actor }) =>
  gradeSampleReview(actor, id),
);
ep(
  registryExtRouter,
  "get",
  "/assessments/:id/marking-consistency",
  EXAMINER,
  null,
  ({ id, actor }) => markingConsistency(actor, id),
);
// EXT010 evidence
ep(registryExtRouter, "get", "/programmes/:id/evidence", EXAMINER, null, ({ id, actor }) =>
  evidenceForReview(actor, id),
);
ep(
  registryExtRouter,
  "post",
  "/evidence/:id/review",
  EXAMINER,
  z.object({ verdict: z.string(), note: z.string().max(2000).default("") }),
  ({ id, body, actor }) => reviewEvidence(actor, id, body.verdict, body.note),
  200,
);
ep(registryExtRouter, "get", "/programmes/:id/evidence-summary", READERS, null, ({ id, actor }) =>
  evidenceReviewSummary(id, actor),
);
// EXT012 discrepancies
ep(
  registryExtRouter,
  "post",
  "/assessments/:id/discrepancies",
  EXAMINER,
  z.object({
    kind: z.string(),
    detail: z.string(),
    candidateCode: z.string().nullish(),
    questionId: z.string().nullish(),
  }),
  ({ id, body, actor }) => reportDiscrepancy(actor, id, body),
);
ep(registryExtRouter, "get", "/my/discrepancies", EXAMINER, null, ({ actor, q }) =>
  myDiscrepancies(actor, q("assessmentId")),
);
ep(registryExtRouter, "get", "/discrepancies", READERS, null, ({ actor, q }) =>
  discrepancyQueue(actor, q("status") ?? "open"),
);
ep(
  registryExtRouter,
  "post",
  "/discrepancies/:id/respond",
  EXAM_OFFICE,
  z.object({ state: z.string(), note: z.string().max(2000).default("") }),
  ({ id, body, actor }) => respondToDiscrepancy(actor, id, body.state, body.note),
  200,
);
// EXT014 report
ep(registryExtRouter, "get", "/appointments/:id/report", EXAMINER, null, ({ id, actor }) =>
  myReport(actor, id),
);
ep(
  registryExtRouter,
  "put",
  "/appointments/:id/report",
  EXAMINER,
  z.object({ summary: z.string().max(8000), recommendation: z.string() }),
  ({ id, body, actor }) => saveReportDraft(actor, id, body),
);
ep(
  registryExtRouter,
  "post",
  "/appointments/:id/report/submit",
  EXAMINER,
  z.object({ confirmOpenDiscrepancies: z.boolean().optional() }),
  ({ id, body, actor }) => submitReport(actor, id, body.confirmOpenDiscrepancies === true),
  200,
);
ep(registryExtRouter, "get", "/reports", READERS, null, ({ actor }) => reportsForOffice(actor));
ep(
  registryExtRouter,
  "post",
  "/appointments/:id/report/acknowledge",
  EXAM_OFFICE,
  z.object({}).passthrough(),
  ({ id, actor }) => acknowledgeReport(actor, id),
  200,
);
// EXT015 export
ep(
  registryExtRouter,
  "post",
  "/assessments/:id/export",
  EXAMINER,
  z.object({ scope: z.string() }),
  ({ id, body, actor }) => exportForExaminer(actor, body.scope, id),
  200,
);
// EXT017 trail
ep(registryExtRouter, "get", "/trail", [...READERS, ...EXAMINER], null, ({ actor, q }) =>
  examinerTrail(actor, {
    examinerUserId: q("examinerUserId"),
    courseId: q("courseId"),
    scope: q("scope"),
    allowed: q("allowed") === undefined ? undefined : q("allowed") === "true",
    limit: Number(q("limit") ?? 100),
  }),
);
ep(registryExtRouter, "get", "/trail/summary", READERS, null, ({ actor, q }) =>
  trailSummary(actor, { scope: q("scope") }),
);
ep(registryExtRouter, "get", "/trail/csv", READERS, null, ({ actor, q }) =>
  trailCsv(actor, { examinerUserId: q("examinerUserId"), scope: q("scope") }),
);
// EXT018 confidentiality
ep(registryExtRouter, "get", "/confidentiality/terms", [...EXAMINER, ...READERS], null, () =>
  Promise.resolve(currentTerms()),
);
ep(registryExtRouter, "get", "/my/confidentiality", EXAMINER, null, ({ actor }) =>
  myAckStatus(actor),
);
ep(
  registryExtRouter,
  "post",
  "/appointments/:id/confidentiality",
  EXAMINER,
  z.object({ version: z.string(), accepted: z.boolean() }),
  ({ id, body, actor }) => acknowledge(actor, id, body.version, body.accepted),
  200,
);
ep(registryExtRouter, "get", "/confidentiality/behind", READERS, null, ({ actor }) =>
  whoIsBehind(actor),
);
// EXT019 conflicts
ep(
  registryExtRouter,
  "post",
  "/courses/:id/conflict",
  EXAMINER,
  z.object({ note: z.string().max(2000) }),
  ({ id, body, actor }) => declareCourseConflict(actor, id, body.note),
);
ep(registryExtRouter, "get", "/my/conflicts", EXAMINER, null, ({ actor }) => myConflicts(actor));
ep(registryExtRouter, "get", "/conflicts", READERS, null, ({ actor }) => conflictRegister(actor));
ep(
  registryExtRouter,
  "post",
  "/conflicts/:id/lift",
  EXAM_OFFICE,
  z.object({ reason: z.string().max(1000) }),
  ({ id, body, actor }) => liftConflict(actor, id, body.reason),
  200,
);
// EXT020 revocation
ep(
  registryExtRouter,
  "get",
  "/appointments/:id/revocation-impact",
  EXAM_OFFICE,
  null,
  ({ id, actor }) => revocationImpact(actor, id),
);
ep(
  registryExtRouter,
  "post",
  "/appointments/:id/revoke",
  EXAM_OFFICE,
  z.object({ reason: z.string().min(5).max(500) }),
  ({ id, body, actor }) => revoke(actor, id, body.reason),
  200,
);
ep(registryExtRouter, "get", "/appointments/revoked", EXAM_OFFICE, null, ({ actor }) =>
  revokedAppointments(actor),
);
