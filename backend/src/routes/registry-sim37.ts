// A37 SIM — mounted at /api/registry-sim37. Thin wrappers over the SIM services.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import { launch, markOpened, myLabLessons } from "../lib/lab-launch-service.js";
import {
  complete as completeReturn,
  destinationFor,
} from "../lib/lab-return-navigation-service.js";
import {
  exportEvidence,
  history as exportHistory,
  verify as verifyEvidence,
} from "../lib/lab-evidence-export-service.js";
import { extend, listForUnit, sendReminders, setDeadline } from "../lib/lab-deadline-service.js";
import { myOpenVisits, recover } from "../lib/lab-session-recovery-service.js";
import {
  createReport,
  mine as myReports,
  move as moveReport,
  queue as reportQueue,
} from "../lib/lab-failure-report-service.js";
import {
  mine as myAccess,
  search as searchAccess,
  suspicious,
} from "../lib/lab-access-audit-service.js";
import {
  health as labHealth,
  list as listLabs,
  register as registerLab,
  setEnabled as setLabEnabled,
} from "../lib/ict-lab-integration-service.js";
import {
  acknowledge as ackAlert,
  list as listAlerts,
  sweep as alertSweep,
} from "../lib/lab-integration-alert-service.js";
export const registrySim37Router = Router();
/* SIM002 / SIM029 / SIM016 (learner) */
ep(registrySim37Router, "get", "/my-labs", [], null, ({ actor }) => myLabLessons(actor));
ep(
  registrySim37Router,
  "post",
  "/lessons/:id/launch",
  [],
  z.object({ returnPath: z.string().max(300) }),
  ({ actor, id, body, req }) => launch(actor, id, body.returnPath, req.ip),
  200,
);
ep(
  registrySim37Router,
  "post",
  "/launches/:id/opened",
  [],
  null,
  ({ actor, id }) => markOpened(actor, id),
  200,
);
ep(
  registrySim37Router,
  "post",
  "/return",
  [],
  z.object({ state: z.string().max(80), status: z.string().max(20).default("exited") }),
  ({ actor, body, req }) => completeReturn(actor, body.state, body.status, req.ip),
  200,
);
ep(registrySim37Router, "get", "/launches/:id/destination", [], null, ({ actor, id }) =>
  destinationFor(actor, id),
);
ep(registrySim37Router, "get", "/open-visits", [], null, ({ actor }) => myOpenVisits(actor));
ep(
  registrySim37Router,
  "post",
  "/launches/:id/recover",
  [],
  null,
  ({ actor, id, req }) => recover(actor, id, req.ip),
  200,
);
/* SIM017 */
ep(
  registrySim37Router,
  "post",
  "/failures",
  [],
  z.object({
    launchId: z.string().optional(),
    category: z.string(),
    description: z.string().max(2000),
  }),
  ({ actor, body }) => createReport(actor, body),
);
ep(registrySim37Router, "get", "/failures/mine", [], null, ({ actor }) => myReports(actor));
ep(registrySim37Router, "get", "/failures", [], null, ({ actor, q }) =>
  reportQueue(actor, q("status") ?? "open"),
);
ep(
  registrySim37Router,
  "post",
  "/failures/:id/move",
  [],
  z.object({ to: z.enum(["open", "triaged", "resolved"]), resolution: z.string().optional() }),
  ({ actor, id, body }) => moveReport(actor, id, body.to, body.resolution),
  200,
);
/* SIM013 */
ep(registrySim37Router, "get", "/units/:id/deadlines", [], null, ({ actor, id }) =>
  listForUnit(actor, id),
);
ep(
  registrySim37Router,
  "post",
  "/lessons/:id/deadline",
  [],
  z.object({
    title: z.string().optional(),
    opensAt: date.optional(),
    dueAt: date,
    lateUntil: date.optional(),
  }),
  ({ actor, id, body }) => setDeadline(actor, id, body),
  200,
);
ep(
  registrySim37Router,
  "post",
  "/lessons/:id/extension",
  [],
  z.object({ studentId: z.string(), newDueAt: date, reason: z.string() }),
  ({ actor, id, body }) => extend(actor, id, body.studentId, body.newDueAt, body.reason),
);
ep(
  registrySim37Router,
  "post",
  "/deadline-reminders/send",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  null,
  () => sendReminders(),
  200,
);
/* SIM009 */
ep(
  registrySim37Router,
  "post",
  "/evidence",
  [],
  z.object({
    studentId: z.string(),
    unitId: z.string(),
    format: z.enum(["json", "csv"]).default("json"),
  }),
  ({ actor, body, req }) => exportEvidence(actor, body.studentId, body.unitId, body.format, req.ip),
  200,
);
ep(registrySim37Router, "get", "/evidence/:id/history", [], null, ({ actor, id }) =>
  exportHistory(actor, id),
);
ep(
  registrySim37Router,
  "post",
  "/evidence/verify",
  [],
  z.object({ document: z.record(z.unknown()), sha256: z.string().length(64) }),
  ({ body }) => verifyEvidence(body.document, body.sha256),
  200,
);
/* SIM020 */
ep(registrySim37Router, "get", "/access-log", [], null, ({ actor, q }) =>
  searchAccess(actor, {
    userId: q("userId"),
    studentId: q("studentId"),
    unitId: q("unitId"),
    action: q("action"),
    days: Number(q("days") ?? 30),
  }),
);
ep(registrySim37Router, "get", "/access-log/suspicious", [], null, ({ actor }) =>
  suspicious(actor),
);
ep(registrySim37Router, "get", "/access-log/mine", [], null, ({ actor }) => myAccess(actor));
/* SIM023 */
ep(registrySim37Router, "get", "/labs", [], null, ({ actor }) => listLabs(actor));
ep(
  registrySim37Router,
  "post",
  "/labs",
  [],
  z.object({
    code: z.string(),
    name: z.string(),
    family: z.string(),
    baseUrlEnv: z.string(),
    ssoSecretEnv: z.string(),
  }),
  ({ actor, body }) => registerLab(actor, body),
);
ep(
  registrySim37Router,
  "post",
  "/labs/:id/health",
  [],
  null,
  ({ actor, id }) => labHealth(actor, id),
  200,
);
ep(
  registrySim37Router,
  "post",
  "/labs/:id/enabled",
  [],
  z.object({ enabled: z.boolean() }),
  ({ actor, id, body }) => setLabEnabled(actor, id, body.enabled),
  200,
);
/* SIM028 */
ep(registrySim37Router, "get", "/alerts", [], null, ({ actor, q }) =>
  listAlerts(actor, q("status") ?? "open"),
);
ep(
  registrySim37Router,
  "post",
  "/alerts/:id/ack",
  [],
  null,
  ({ actor, id }) => ackAlert(actor, id),
  200,
);
ep(
  registrySim37Router,
  "post",
  "/alerts/sweep",
  ["SUPER_ADMIN", "ICT_ADMIN"],
  null,
  () => alertSweep(),
  200,
);
