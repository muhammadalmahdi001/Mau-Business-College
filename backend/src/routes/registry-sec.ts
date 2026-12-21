// A35 SEC026/028/029/030/036/037 — mounted at /api/registry-sec. Reporting an incident is open to any signed-in user; everything else is the ICT office, principal and (read-only) auditors.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import { sealNowManual, sealStatus, verifyAuditChain } from "../lib/audit-log-seal-service.js";
import {
  incidentRegister,
  myIncidentReports,
  reportIncident,
} from "../lib/security-incident-report-service.js";
import {
  advanceIncident,
  assignIncident,
  incidentTimeline,
  recordRegulatorNotified,
  sweepIncidentSla,
} from "../lib/incident-response-workflow-service.js";
import {
  acceptRisk,
  assignOwner,
  markFalsePositive,
  markFixed,
  recordVulnerability,
  sweepVulnerabilities,
  vulnerabilityRegister,
} from "../lib/vulnerability-management-service.js";
import {
  planRestoreTest,
  recordRestoreResult,
  restoreTestHistory,
  restoreTestsDue,
} from "../lib/backup-restoration-test-service.js";
import {
  drExerciseHistory,
  drExercisesDue,
  planDrExercise,
  recordDrResult,
} from "../lib/disaster-recovery-test-service.js";

export const registrySecRouter = Router();
const ICT = ["ICT_ADMIN", "SUPER_ADMIN", "PRINCIPAL"] as const;
const READ = [...ICT, "AUDITOR", "QA_OFFICER"] as const;
// SEC026
ep(registrySecRouter, "get", "/audit-seal/status", READ, null, ({ actor }) => sealStatus(actor));
ep(
  registrySecRouter,
  "post",
  "/audit-seal/seal-now",
  ICT,
  z.object({}).passthrough(),
  ({ actor }) => sealNowManual(actor),
  200,
);
ep(registrySecRouter, "get", "/audit-seal/verify", READ, null, ({ actor, q }) =>
  verifyAuditChain(actor, { last: Number(q("last") ?? 200) }),
);
// SEC028 / SEC029
ep(
  registrySecRouter,
  "post",
  "/incidents",
  [],
  z.object({
    title: z.string(),
    description: z.string(),
    category: z.string(),
    severity: z.string(),
    detectedAt: date.nullish(),
    affectsPersonalData: z.boolean().optional(),
  }),
  ({ body, actor }) => reportIncident(actor, body),
);
ep(registrySecRouter, "get", "/incidents/mine", [], null, ({ actor }) => myIncidentReports(actor));
ep(registrySecRouter, "get", "/incidents", [...READ], null, ({ actor, q }) =>
  incidentRegister(actor, { status: q("status"), severity: q("severity") }),
);
ep(registrySecRouter, "get", "/incidents/:id", [], null, ({ id, actor }) =>
  incidentTimeline(actor, id),
);
ep(
  registrySecRouter,
  "post",
  "/incidents/:id/assign",
  ICT,
  z.object({ assigneeId: z.string() }),
  ({ id, body, actor }) => assignIncident(actor, id, body.assigneeId),
  200,
);
ep(
  registrySecRouter,
  "post",
  "/incidents/:id/advance",
  ICT,
  z.object({
    to: z.string(),
    note: z.string(),
    rootCause: z.string().optional(),
    lessons: z.string().optional(),
    regulatorNotified: z.boolean().optional(),
  }),
  ({ id, body, actor }) => advanceIncident(actor, id, body.to, body.note, body),
  200,
);
ep(
  registrySecRouter,
  "post",
  "/incidents/:id/regulator-notified",
  ICT,
  z.object({ note: z.string() }),
  ({ id, body, actor }) => recordRegulatorNotified(actor, id, body.note),
  200,
);
ep(
  registrySecRouter,
  "post",
  "/incidents/sweep",
  ICT,
  z.object({}).passthrough(),
  () => sweepIncidentSla(),
  200,
);
// SEC030
ep(
  registrySecRouter,
  "post",
  "/vulnerabilities",
  ICT,
  z.object({
    title: z.string(),
    component: z.string(),
    source: z.string(),
    severity: z.string().nullish(),
    cvss: z.number().min(0).max(10).nullish(),
    description: z.string().max(4000).nullish(),
    ownerId: z.string().nullish(),
  }),
  ({ body, actor }) => recordVulnerability(actor, body),
);
ep(registrySecRouter, "get", "/vulnerabilities", READ, null, ({ actor, q }) =>
  vulnerabilityRegister(actor, {
    status: q("status"),
    severity: q("severity"),
    overdueOnly: q("overdueOnly") === "true",
  }),
);
ep(
  registrySecRouter,
  "post",
  "/vulnerabilities/:id/owner",
  ICT,
  z.object({ ownerId: z.string() }),
  ({ id, body, actor }) => assignOwner(actor, id, body.ownerId),
  200,
);
ep(
  registrySecRouter,
  "post",
  "/vulnerabilities/:id/fixed",
  [],
  z.object({ note: z.string() }),
  ({ id, body, actor }) => markFixed(actor, id, body.note),
  200,
);
ep(
  registrySecRouter,
  "post",
  "/vulnerabilities/:id/false-positive",
  ICT,
  z.object({ note: z.string() }),
  ({ id, body, actor }) => markFalsePositive(actor, id, body.note),
  200,
);
ep(
  registrySecRouter,
  "post",
  "/vulnerabilities/:id/accept-risk",
  ICT,
  z.object({ reason: z.string(), until: date }),
  ({ id, body, actor }) => acceptRisk(actor, id, body.reason, body.until),
  200,
);
ep(
  registrySecRouter,
  "post",
  "/vulnerabilities/sweep",
  ICT,
  z.object({}).passthrough(),
  () => sweepVulnerabilities(),
  200,
);
// SEC036 / SEC037
ep(
  registrySecRouter,
  "post",
  "/restore-tests",
  ICT,
  z.object({ scope: z.string(), scheduledFor: date, targetMinutes: z.number().int() }),
  ({ body, actor }) => planRestoreTest(actor, body),
);
ep(
  registrySecRouter,
  "post",
  "/restore-tests/:id/result",
  ICT,
  z.object({
    actualMinutes: z.number().int(),
    checksumVerified: z.boolean(),
    findings: z.string().nullish(),
  }),
  ({ id, body, actor }) => recordRestoreResult(actor, id, body),
  200,
);
ep(registrySecRouter, "get", "/restore-tests", READ, null, ({ actor }) =>
  restoreTestHistory(actor),
);
ep(registrySecRouter, "get", "/restore-tests/due", READ, null, ({ actor }) =>
  restoreTestsDue(actor),
);
ep(
  registrySecRouter,
  "post",
  "/dr-exercises",
  ICT,
  z.object({
    scope: z.string(),
    scheduledFor: date,
    targetMinutes: z.number().int(),
    dataLossMinutesTarget: z.number().int().min(0),
  }),
  ({ body, actor }) => planDrExercise(actor, body),
);
ep(
  registrySecRouter,
  "post",
  "/dr-exercises/:id/result",
  ICT,
  z.object({
    actualMinutes: z.number().int(),
    dataLossMinutesActual: z.number().int().min(0),
    findings: z.string().nullish(),
  }),
  ({ id, body, actor }) => recordDrResult(actor, id, body),
  200,
);
ep(registrySecRouter, "get", "/dr-exercises", READ, null, ({ actor }) => drExerciseHistory(actor));
ep(registrySecRouter, "get", "/dr-exercises/due", READ, null, ({ actor }) => drExercisesDue(actor));
