// A33 CBA004,010,014,015,017,021,022,023,024,025,029,030,032,033,034 — mounted at /api/registry-cba.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date, OFFICE, OVERSIGHT } from "./a33-route-kit.js";
import {
  authoriseAssessor,
  listAuthorizations,
  revokeAuthorization,
} from "../lib/assessor-authorization-service.js";
import {
  bookScenario,
  completeScenarioRun,
  createScenario,
  listScenarios,
  myScenarioRuns,
  publishScenario,
} from "../lib/workplace-scenario-service.js";
import {
  declarationFor,
  declarationText,
  signDeclaration,
  unsignedEvidence,
} from "../lib/evidence-authenticity-declaration-service.js";
import {
  competencyProgress,
  myProgress,
  setElementProgress,
} from "../lib/competency-progress-service.js";
import { resubmissionHistory, resubmitEvidence } from "../lib/evidence-resubmission-service.js";
import {
  authenticityHistory,
  reviewAuthenticity,
} from "../lib/evidence-authenticity-review-service.js";
import { latestCurrency, reviewCurrency, staleEvidence } from "../lib/evidence-currency-service.js";
import { decideValidity, validityHistory } from "../lib/evidence-validity-service.js";
import {
  assessorAgreementRate,
  claimSample,
  drawSample,
  moderate,
  moderationQueue,
} from "../lib/assessor-moderation-service.js";
import { recordIndependentReview, reviewsFor } from "../lib/independent-review-service.js";
import {
  bookCandidate,
  cancelSession,
  listSessions,
  scheduleSession,
} from "../lib/practical-scheduling-service.js";
import { recordPracticalAttendance, sessionRegister } from "../lib/practical-attendance-service.js";
import { closeIncident, listIncidents, reportIncident } from "../lib/practical-incident-service.js";
import {
  listHolds,
  placeHold,
  releaseHold,
  runEvidenceRetention,
  setProgrammeRetention,
} from "../lib/evidence-retention-service.js";
import {
  decideAuditExport,
  generateAuditExport,
  listAuditExports,
  requestAuditExport,
} from "../lib/evidence-audit-export-service.js";

export const registryCbaRouter = Router();
const ASSESS = [...OFFICE, "TRAINER", "PROGRAMME_COORDINATOR", "EXTERNAL_EXAMINER"] as const;
const SEE = [...ASSESS, ...OVERSIGHT] as const;
// CBA017
ep(
  registryCbaRouter,
  "post",
  "/authorizations",
  OFFICE,
  z.object({
    userId: z.string(),
    competencyId: z.string(),
    qualificationRef: z.string().max(160),
    awardingBody: z.string().max(160),
    validFrom: date,
    validTo: date,
  }),
  async ({ body, actor }) => authoriseAssessor(body, actor.id),
);
ep(registryCbaRouter, "get", "/authorizations", SEE, null, async ({ q }) =>
  listAuthorizations({ userId: q("userId"), competencyId: q("competencyId") }),
);
ep(
  registryCbaRouter,
  "post",
  "/authorizations/:id/revoke",
  OFFICE,
  null,
  async ({ id, actor }) => revokeAuthorization(id, actor.id),
  200,
);
// CBA004
ep(
  registryCbaRouter,
  "post",
  "/scenarios",
  ASSESS,
  z.object({
    competencyId: z.string(),
    title: z.string().max(160),
    context: z.string().max(4000),
    tasks: z
      .array(z.object({ text: z.string().max(500) }))
      .min(1)
      .max(15),
    safetyNotes: z.string().max(1000).nullish(),
    workplaceType: z.string(),
  }),
  async ({ body, actor }) => createScenario(body, actor.id),
);
ep(
  registryCbaRouter,
  "post",
  "/scenarios/:id/publish",
  ASSESS,
  null,
  async ({ id, actor }) => publishScenario(id, actor.id),
  200,
);
ep(registryCbaRouter, "get", "/scenarios", SEE, null, async ({ q }) =>
  listScenarios(q("competencyId")),
);
ep(
  registryCbaRouter,
  "post",
  "/scenarios/:id/book",
  ASSESS,
  z.object({ studentId: z.string(), assessorId: z.string(), scheduledFor: date }),
  async ({ id, body, actor }) => bookScenario({ scenarioId: id, ...body }, actor.id),
);
ep(
  registryCbaRouter,
  "post",
  "/scenario-runs/:id/complete",
  ASSESS,
  z.object({
    outcome: z.string(),
    observations: z
      .array(
        z.object({
          task: z.number().int(),
          met: z.boolean(),
          note: z.string().max(500).optional(),
        }),
      )
      .min(1),
  }),
  async ({ id, body, actor }) => completeScenarioRun(id, body, actor),
  200,
);
ep(registryCbaRouter, "get", "/scenario-runs/mine", ASSESS, null, async ({ actor }) =>
  myScenarioRuns(actor.id),
);
// CBA010
ep(registryCbaRouter, "get", "/declaration-text", [], null, async () => ({
  text: declarationText(),
}));
ep(
  registryCbaRouter,
  "post",
  "/evidence/:id/declaration",
  ["STUDENT"],
  z.object({ statement: z.string().max(500) }),
  async ({ id, body, actor }) => signDeclaration(id, body.statement, actor.id),
);
ep(registryCbaRouter, "get", "/evidence/:id/declaration", SEE, null, async ({ id }) =>
  declarationFor(id),
);
ep(registryCbaRouter, "get", "/evidence/unsigned/mine", ["STUDENT"], null, async ({ actor }) =>
  unsignedEvidence(actor.id),
);
// CBA014
ep(
  registryCbaRouter,
  "post",
  "/progress",
  ASSESS,
  z.object({
    studentId: z.string(),
    competencyId: z.string(),
    elementId: z.string(),
    status: z.string(),
    evidenceId: z.string().nullish(),
  }),
  async ({ body, actor }) => setElementProgress(body, actor),
  200,
);
ep(registryCbaRouter, "get", "/progress", SEE, null, async ({ q }) =>
  competencyProgress(q("studentId") ?? "", q("competencyId") ?? ""),
);
ep(registryCbaRouter, "get", "/progress/mine", ["STUDENT"], null, async ({ actor }) =>
  myProgress(actor.id),
);
// CBA015
ep(
  registryCbaRouter,
  "post",
  "/evidence/:id/resubmit",
  ["STUDENT"],
  z.object({
    description: z.string().max(2000),
    fileAssetIds: z.array(z.string()).max(10).optional(),
    evidenceUrl: z.string().max(500).nullish(),
  }),
  async ({ id, body, actor }) => resubmitEvidence(id, body, actor.id),
);
ep(
  registryCbaRouter,
  "get",
  "/evidence/:id/resubmissions",
  [...SEE, "STUDENT"],
  null,
  async ({ id }) => resubmissionHistory(id),
);
// CBA022 / CBA023 / CBA021
ep(
  registryCbaRouter,
  "post",
  "/evidence/:id/authenticity",
  ASSESS,
  z.object({ method: z.string(), outcome: z.string(), note: z.string().max(1000).nullish() }),
  async ({ id, body, actor }) => reviewAuthenticity(id, body, actor),
);
ep(registryCbaRouter, "get", "/evidence/:id/authenticity", SEE, null, async ({ id }) =>
  authenticityHistory(id),
);
ep(
  registryCbaRouter,
  "post",
  "/evidence/:id/currency",
  ASSESS,
  z.object({ evidenceDate: date, maxAgeMonths: z.number().int().optional() }),
  async ({ id, body, actor }) => reviewCurrency(id, body, actor),
);
ep(registryCbaRouter, "get", "/evidence/:id/currency", SEE, null, async ({ id }) =>
  latestCurrency(id),
);
ep(registryCbaRouter, "get", "/evidence/stale", SEE, null, async ({ q }) =>
  staleEvidence(q("competencyId")),
);
ep(
  registryCbaRouter,
  "post",
  "/evidence/:id/validity",
  ASSESS,
  z.object({
    valid: z.boolean(),
    authentic: z.boolean(),
    sufficient: z.boolean(),
    current: z.boolean(),
    note: z.string().max(1000).nullish(),
  }),
  async ({ id, body, actor }) => decideValidity(id, body, actor),
);
ep(registryCbaRouter, "get", "/evidence/:id/validity", SEE, null, async ({ id }) =>
  validityHistory(id),
);
// CBA024 / CBA025
ep(
  registryCbaRouter,
  "post",
  "/moderation/sample",
  [...OFFICE, "QA_OFFICER", "PROGRAMME_COORDINATOR"],
  z.object({ competencyId: z.string(), percent: z.number().int(), seed: z.string().max(60) }),
  async ({ body, actor }) => drawSample(body.competencyId, body.percent, body.seed, actor.id),
  200,
);
ep(registryCbaRouter, "get", "/moderation/queue", SEE, null, async ({ q }) =>
  moderationQueue({ status: q("status"), moderatorId: q("moderatorId") }),
);
ep(
  registryCbaRouter,
  "post",
  "/moderation/:id/claim",
  [...ASSESS, "QA_OFFICER"],
  null,
  async ({ id, actor }) => claimSample(id, actor.id),
  200,
);
ep(
  registryCbaRouter,
  "post",
  "/moderation/:id/decide",
  [...ASSESS, "QA_OFFICER"],
  z.object({ outcome: z.string(), note: z.string().max(1000).nullish() }),
  async ({ id, body, actor }) => moderate(id, body, actor),
  200,
);
ep(registryCbaRouter, "get", "/moderation/assessor/:id/agreement", SEE, null, async ({ id }) =>
  assessorAgreementRate(id),
);
ep(
  registryCbaRouter,
  "post",
  "/evidence/:id/independent-review",
  [...OFFICE, "QA_OFFICER", "EXTERNAL_EXAMINER", "AUDITOR"],
  z.object({ outcome: z.string(), note: z.string().max(2000) }),
  async ({ id, body, actor }) => recordIndependentReview(id, body, actor),
);
ep(registryCbaRouter, "get", "/evidence/:id/independent-review", SEE, null, async ({ id }) =>
  reviewsFor(id),
);
// CBA029 / 030 / 032
ep(
  registryCbaRouter,
  "post",
  "/practical-sessions",
  [...OFFICE, "PROGRAMME_COORDINATOR", "TRAINER"],
  z.object({
    assessmentId: z.string(),
    assessorId: z.string(),
    venue: z.string().max(160),
    startsAt: date,
    endsAt: date,
    capacity: z.number().int(),
  }),
  async ({ body, actor }) => scheduleSession(body, actor.id),
);
ep(registryCbaRouter, "get", "/practical-sessions", SEE, null, async ({ q }) =>
  listSessions({ assessmentId: q("assessmentId"), assessorId: q("assessorId") }),
);
ep(
  registryCbaRouter,
  "post",
  "/practical-sessions/:id/book",
  [...OFFICE, "PROGRAMME_COORDINATOR", "TRAINER"],
  z.object({ studentId: z.string() }),
  async ({ id, body, actor }) => bookCandidate(id, body.studentId, actor.id),
);
ep(
  registryCbaRouter,
  "post",
  "/practical-sessions/:id/cancel",
  [...OFFICE, "PROGRAMME_COORDINATOR"],
  z.object({ reason: z.string().max(300) }),
  async ({ id, body, actor }) => cancelSession(id, body.reason, actor.id),
  200,
);
ep(
  registryCbaRouter,
  "post",
  "/practical-sessions/:id/attendance",
  ASSESS,
  z.object({ studentId: z.string(), state: z.string() }),
  async ({ id, body, actor }) => recordPracticalAttendance(id, body.studentId, body.state, actor),
  200,
);
ep(registryCbaRouter, "get", "/practical-sessions/:id/register", SEE, null, async ({ id }) =>
  sessionRegister(id),
);
ep(
  registryCbaRouter,
  "post",
  "/practical-sessions/:id/incidents",
  ASSESS,
  z.object({
    studentId: z.string().nullish(),
    kind: z.string(),
    description: z.string().max(3000),
    danger: z.boolean().optional(),
    actionTaken: z.string().max(1000).nullish(),
  }),
  async ({ id, body, actor }) => reportIncident({ sessionId: id, ...body }, actor.id),
);
ep(registryCbaRouter, "get", "/practical-incidents", SEE, null, async ({ q }) =>
  listIncidents({ sessionId: q("sessionId"), status: q("status") }),
);
ep(
  registryCbaRouter,
  "post",
  "/practical-incidents/:id/close",
  [...OFFICE, "QA_OFFICER", "PROGRAMME_COORDINATOR"],
  z.object({ actionTaken: z.string().max(1000) }),
  async ({ id, body, actor }) => closeIncident(id, body.actionTaken, actor.id),
  200,
);
// CBA033 / 034
ep(
  registryCbaRouter,
  "put",
  "/retention/:id",
  OFFICE,
  z.object({ retainMonths: z.number().int() }),
  async ({ id, body, actor }) => setProgrammeRetention(id, body.retainMonths, actor.id),
  200,
);
ep(
  registryCbaRouter,
  "post",
  "/retention/:id/run",
  OFFICE,
  z.object({ dryRun: z.boolean() }),
  async ({ id, body, actor }) => runEvidenceRetention(id, body.dryRun, actor.id),
  200,
);
ep(
  registryCbaRouter,
  "post",
  "/evidence/:id/hold",
  OFFICE,
  z.object({ reason: z.string().max(500) }),
  async ({ id, body, actor }) => placeHold(id, body.reason, actor.id),
);
ep(
  registryCbaRouter,
  "post",
  "/holds/:id/release",
  OFFICE,
  null,
  async ({ id, actor }) => releaseHold(id, actor.id),
  200,
);
ep(registryCbaRouter, "get", "/holds", SEE, null, async ({ q }) => listHolds(q("evidenceId")));
ep(
  registryCbaRouter,
  "post",
  "/audit-exports",
  [...OFFICE, "QA_OFFICER", "AUDITOR"],
  z.object({
    purpose: z.string().max(500),
    programmeId: z.string().nullish(),
    evidenceIds: z.array(z.string()).max(500).nullish(),
    includeIdentity: z.boolean().optional(),
  }),
  async ({ body, actor }) => requestAuditExport(body, actor.id),
);
ep(
  registryCbaRouter,
  "post",
  "/audit-exports/:id/decide",
  OFFICE,
  z.object({ approve: z.boolean() }),
  async ({ id, body, actor }) => decideAuditExport(id, body.approve, actor.id),
  200,
);
ep(
  registryCbaRouter,
  "post",
  "/audit-exports/:id/deliver",
  [...OFFICE, "QA_OFFICER", "AUDITOR"],
  null,
  async ({ id, actor }) => generateAuditExport(id, actor.id),
  200,
);
ep(
  registryCbaRouter,
  "get",
  "/audit-exports",
  [...OFFICE, "QA_OFFICER", "AUDITOR"],
  null,
  async ({ q }) => listAuditExports(q("status")),
);
