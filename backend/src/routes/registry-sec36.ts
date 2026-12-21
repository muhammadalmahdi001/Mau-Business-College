// A36 SEC — mounted at /api/registry-sec36. Thin wrappers: each endpoint calls one SEC service (services own permission checks).
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import {
  registerKey,
  recordRotation,
  retireKey,
  register as keyRegister,
  sweep as keySweep,
} from "../lib/key-rotation-service.js";
import { importNpmAudit, dependencyHistory } from "../lib/dependency-scan-service.js";
import { importSarif, sastHistory } from "../lib/static-analysis-service.js";
import { importZap, dastHistory } from "../lib/dynamic-analysis-service.js";
import {
  plan as planPen,
  advance as advancePen,
  addFinding as penFinding,
  markRetested,
  list as listPen,
} from "../lib/pen-test-support-service.js";
import {
  record as recordBackup,
  verify as verifyBackup,
  report as backupReport,
  staleCheck,
} from "../lib/backup-protection-service.js";
import {
  draft as draftPia,
  submit as submitPia,
  decide as decidePia,
  list as listPia,
  get as getPia,
} from "../lib/privacy-impact-assessment-service.js";
import {
  proposeNotice,
  approve as approveNotice,
  send as sendNotice,
  board as breachBoard,
  deadlineSweep,
} from "../lib/breach-response-service.js";
import {
  add as addProcessor,
  recordAgreement,
  recordReview,
  retire as retireProcessor,
  inventory,
} from "../lib/third-party-processor-service.js";
import {
  request as requestTransfer,
  decide as decideTransfer,
  register as transferRegister,
  unreviewed,
} from "../lib/cross-border-transfer-review-service.js";
import {
  setObjective,
  approve as approveObjective,
  status as objectiveStatus,
} from "../lib/recovery-objectives-service.js";
export const registrySec36Router = Router();
/* SEC021 */
ep(registrySec36Router, "get", "/keys", [], null, ({ actor }) => keyRegister(actor));
ep(
  registrySec36Router,
  "post",
  "/keys",
  [],
  z.object({
    name: z.string(),
    purpose: z.string(),
    rotateEveryDays: z.number().int(),
    lastRotatedAt: date.optional(),
    ownerId: z.string().optional(),
  }),
  ({ actor, body }) => registerKey(actor, body),
);
ep(
  registrySec36Router,
  "post",
  "/keys/:id/rotated",
  [],
  z.object({ rotatedAt: date.optional() }),
  ({ actor, id, body }) => recordRotation(actor, id, body.rotatedAt),
  200,
);
ep(
  registrySec36Router,
  "post",
  "/keys/:id/retire",
  [],
  null,
  ({ actor, id }) => retireKey(actor, id),
  200,
);
ep(
  registrySec36Router,
  "post",
  "/keys/sweep",
  ["ICT_ADMIN", "SUPER_ADMIN"],
  null,
  () => keySweep(),
  200,
);
/* SEC031/032/033 */
ep(
  registrySec36Router,
  "post",
  "/scans/dependency",
  [],
  z.object({ report: z.string() }),
  ({ actor, body }) => importNpmAudit(actor, body.report),
);
ep(
  registrySec36Router,
  "post",
  "/scans/sast",
  [],
  z.object({ tool: z.string().optional(), report: z.string() }),
  ({ actor, body }) => importSarif(actor, body.tool ?? "", body.report),
);
ep(
  registrySec36Router,
  "post",
  "/scans/dast",
  [],
  z.object({ report: z.string() }),
  ({ actor, body }) => importZap(actor, body.report),
);
ep(registrySec36Router, "get", "/scans/dependency", [], null, ({ actor }) =>
  dependencyHistory(actor),
);
ep(registrySec36Router, "get", "/scans/sast", [], null, ({ actor }) => sastHistory(actor));
ep(registrySec36Router, "get", "/scans/dast", [], null, ({ actor }) => dastHistory(actor));
/* SEC034 */
ep(registrySec36Router, "get", "/pentests", [], null, ({ actor }) => listPen(actor));
ep(
  registrySec36Router,
  "post",
  "/pentests",
  [],
  z.object({
    title: z.string(),
    vendor: z.string(),
    scope: z.string(),
    startsOn: date,
    endsOn: date,
  }),
  ({ actor, body }) => planPen(actor, body),
);
ep(
  registrySec36Router,
  "post",
  "/pentests/:id/advance",
  [],
  z.object({ to: z.string(), summary: z.string().optional() }),
  ({ actor, id, body }) => advancePen(actor, id, body.to, body.summary),
  200,
);
ep(
  registrySec36Router,
  "post",
  "/pentests/:id/findings",
  [],
  z.object({
    title: z.string(),
    component: z.string(),
    severity: z.string(),
    cvss: z.number().optional(),
    description: z.string().optional(),
  }),
  ({ actor, id, body }) => penFinding(actor, id, body),
);
ep(
  registrySec36Router,
  "post",
  "/pentests/:id/retested",
  [],
  null,
  ({ actor, id }) => markRetested(actor, id),
  200,
);
/* SEC035 */
ep(registrySec36Router, "get", "/backups", [], null, ({ actor }) => backupReport(actor));
ep(
  registrySec36Router,
  "post",
  "/backups",
  [],
  z.object({
    name: z.string(),
    takenAt: date,
    location: z.string(),
    sizeBytes: z.number().int().optional(),
    sha256: z.string(),
    encrypted: z.boolean(),
    offsite: z.boolean(),
  }),
  ({ actor, body }) => recordBackup(actor, body),
);
ep(
  registrySec36Router,
  "post",
  "/backups/:id/verify",
  [],
  z.object({ sha256: z.string() }),
  ({ actor, id, body }) => verifyBackup(actor, id, body.sha256),
  200,
);
ep(
  registrySec36Router,
  "post",
  "/backups/stale-check",
  ["ICT_ADMIN", "SUPER_ADMIN"],
  null,
  () => staleCheck(),
  200,
);
/* SEC045 */
const risk = z.object({
  risk: z.string(),
  likelihood: z.number().int(),
  impact: z.number().int(),
  mitigation: z.string().optional(),
});
ep(registrySec36Router, "get", "/pia", [], null, ({ actor, q }) => listPia(actor, q("status")));
ep(registrySec36Router, "get", "/pia/:id", [], null, ({ actor, id }) => getPia(actor, id));
ep(
  registrySec36Router,
  "post",
  "/pia",
  [],
  z.object({
    title: z.string(),
    systemName: z.string(),
    purpose: z.string(),
    dataCategories: z.array(z.string()),
    specialCategory: z.boolean().optional(),
    risks: z.array(risk),
  }),
  ({ actor, body }) => draftPia(actor, body),
);
ep(
  registrySec36Router,
  "post",
  "/pia/:id/submit",
  [],
  null,
  ({ actor, id }) => submitPia(actor, id),
  200,
);
ep(
  registrySec36Router,
  "post",
  "/pia/:id/decide",
  [],
  z.object({ approve: z.boolean(), note: z.string() }),
  ({ actor, id, body }) => decidePia(actor, id, body.approve, body.note),
  200,
);
/* SEC046 */
ep(registrySec36Router, "get", "/breach", [], null, ({ actor }) => breachBoard(actor));
ep(
  registrySec36Router,
  "post",
  "/breach/notices",
  [],
  z.object({
    incidentId: z.string(),
    audience: z.string(),
    body: z.string().optional(),
    recipients: z.array(z.string()).optional(),
    affected: z.number().int().optional(),
  }),
  ({ actor, body }) => proposeNotice(actor, body.incidentId, body.audience, body),
);
ep(
  registrySec36Router,
  "post",
  "/breach/notices/:id/approve",
  [],
  null,
  ({ actor, id }) => approveNotice(actor, id),
  200,
);
ep(
  registrySec36Router,
  "post",
  "/breach/notices/:id/send",
  [],
  null,
  ({ actor, id }) => sendNotice(actor, id),
  200,
);
ep(
  registrySec36Router,
  "post",
  "/breach/deadline-check",
  ["ICT_ADMIN", "SUPER_ADMIN", "PRINCIPAL"],
  null,
  () => deadlineSweep(),
  200,
);
/* SEC047 */
ep(registrySec36Router, "get", "/processors", [], null, ({ actor }) => inventory(actor));
ep(
  registrySec36Router,
  "post",
  "/processors",
  [],
  z.object({
    name: z.string(),
    service: z.string(),
    dataCategories: z.array(z.string()),
    country: z.string(),
    riskTier: z.string().optional(),
    contactEmail: z.string().optional(),
    reviewEveryDays: z.number().int().optional(),
  }),
  ({ actor, body }) => addProcessor(actor, body),
);
ep(
  registrySec36Router,
  "post",
  "/processors/:id/agreement",
  [],
  z.object({ signedOn: date, expiresOn: date.optional() }),
  ({ actor, id, body }) => recordAgreement(actor, id, body.signedOn, body.expiresOn ?? null),
  200,
);
ep(
  registrySec36Router,
  "post",
  "/processors/:id/reviewed",
  [],
  null,
  ({ actor, id }) => recordReview(actor, id),
  200,
);
ep(
  registrySec36Router,
  "post",
  "/processors/:id/retire",
  [],
  null,
  ({ actor, id }) => retireProcessor(actor, id),
  200,
);
/* SEC048 */
ep(registrySec36Router, "get", "/transfers", [], null, ({ actor }) => transferRegister(actor));
ep(registrySec36Router, "get", "/transfers/unreviewed", [], null, ({ actor }) => unreviewed(actor));
ep(
  registrySec36Router,
  "post",
  "/transfers",
  [],
  z.object({
    processorId: z.string(),
    country: z.string(),
    mechanism: z.string(),
    safeguards: z.string(),
  }),
  ({ actor, body }) => requestTransfer(actor, body),
);
ep(
  registrySec36Router,
  "post",
  "/transfers/:id/decide",
  [],
  z.object({ approve: z.boolean(), note: z.string() }),
  ({ actor, id, body }) => decideTransfer(actor, id, body.approve, body.note),
  200,
);
/* SEC059 */
ep(registrySec36Router, "get", "/objectives", [], null, ({ actor }) => objectiveStatus(actor));
ep(
  registrySec36Router,
  "post",
  "/objectives",
  [],
  z.object({
    systemName: z.string(),
    tier: z.string(),
    rpoMinutes: z.number().int(),
    rtoMinutes: z.number().int(),
  }),
  ({ actor, body }) => setObjective(actor, body),
);
ep(
  registrySec36Router,
  "post",
  "/objectives/:id/approve",
  [],
  null,
  ({ actor, id }) => approveObjective(actor, id),
  200,
);
