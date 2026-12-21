// A45 TST — mounted at /api/registry-tst45. One status route set per test pack (status, self-check, record a run, history, findings), plus the role matrix, the stored audit-chain check and the release verdict.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as roleMatrix from "../lib/tests-role-permission-matrix-service.js";
import * as enrolment from "../lib/tests-course-enrolment-service.js";
import * as publication from "../lib/tests-content-publication-service.js";
import * as submission from "../lib/tests-assignment-submission-service.js";
import * as gradeApproval from "../lib/tests-grade-approval-service.js";
import * as uploadSecurity from "../lib/tests-file-upload-security-service.js";
import * as delivery from "../lib/tests-notification-delivery-service.js";
import * as aiAccess from "../lib/tests-ai-access-control-service.js";
import * as privacy from "../lib/tests-data-privacy-service.js";
import * as auditIntegrity from "../lib/tests-audit-log-integrity-service.js";
import * as recovery from "../lib/tests-error-recovery-service.js";
import * as importValidation from "../lib/tests-data-import-validation-service.js";
import * as exportPermissions from "../lib/tests-data-export-permissions-service.js";
import * as release from "../lib/tests-release-readiness-service.js";

export const registryTst45Router = Router();
const R = registryTst45Router;
const DEV = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER", "AUDITOR"] as const;
const REC = ["SUPER_ADMIN", "ICT_ADMIN", "QA_OFFICER"] as const;
const runBody = z.object({
  source: z.string().max(12),
  tests: z.number().int(),
  passed: z.number().int(),
  failed: z.number().int(),
  skipped: z.number().int(),
  durationMs: z.number().int(),
  failures: z
    .array(z.object({ name: z.string().max(200), message: z.string().max(1000) }))
    .max(50)
    .optional(),
});
/* TST007 */
ep(R, "get", "/role-permission-matrix/status", DEV, null, ({ actor }) => roleMatrix.status(actor));
ep(
  R,
  "post",
  "/role-permission-matrix/self-check",
  DEV,
  null,
  ({ actor }) => roleMatrix.selfCheck(actor),
  200,
);
ep(R, "post", "/role-permission-matrix/runs", REC, runBody, ({ actor, body }) =>
  roleMatrix.record(actor, body),
);
ep(R, "get", "/role-permission-matrix/runs", DEV, null, ({ actor, q }) =>
  roleMatrix.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/role-permission-matrix/findings", DEV, null, ({ actor, q }) =>
  roleMatrix.findings(actor, q("status")),
);
ep(R, "get", "/role-permission-matrix/details", DEV, null, ({ actor }) =>
  roleMatrix.details(actor),
);
/* TST008 */
ep(R, "get", "/course-enrolment/status", DEV, null, ({ actor }) => enrolment.status(actor));
ep(
  R,
  "post",
  "/course-enrolment/self-check",
  DEV,
  null,
  ({ actor }) => enrolment.selfCheck(actor),
  200,
);
ep(R, "post", "/course-enrolment/runs", REC, runBody, ({ actor, body }) =>
  enrolment.record(actor, body),
);
ep(R, "get", "/course-enrolment/runs", DEV, null, ({ actor, q }) =>
  enrolment.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/course-enrolment/findings", DEV, null, ({ actor, q }) =>
  enrolment.findings(actor, q("status")),
);
ep(R, "get", "/course-enrolment/details", DEV, null, ({ actor }) => enrolment.details(actor));
/* TST009 */
ep(R, "get", "/content-publication/status", DEV, null, ({ actor }) => publication.status(actor));
ep(
  R,
  "post",
  "/content-publication/self-check",
  DEV,
  null,
  ({ actor }) => publication.selfCheck(actor),
  200,
);
ep(R, "post", "/content-publication/runs", REC, runBody, ({ actor, body }) =>
  publication.record(actor, body),
);
ep(R, "get", "/content-publication/runs", DEV, null, ({ actor, q }) =>
  publication.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/content-publication/findings", DEV, null, ({ actor, q }) =>
  publication.findings(actor, q("status")),
);
ep(R, "get", "/content-publication/details", DEV, null, ({ actor }) => publication.details(actor));
/* TST010 */
ep(R, "get", "/assignment-submission/status", DEV, null, ({ actor }) => submission.status(actor));
ep(
  R,
  "post",
  "/assignment-submission/self-check",
  DEV,
  null,
  ({ actor }) => submission.selfCheck(actor),
  200,
);
ep(R, "post", "/assignment-submission/runs", REC, runBody, ({ actor, body }) =>
  submission.record(actor, body),
);
ep(R, "get", "/assignment-submission/runs", DEV, null, ({ actor, q }) =>
  submission.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/assignment-submission/findings", DEV, null, ({ actor, q }) =>
  submission.findings(actor, q("status")),
);
ep(R, "get", "/assignment-submission/details", DEV, null, ({ actor }) => submission.details(actor));
/* TST014 */
ep(R, "get", "/grade-approval/status", DEV, null, ({ actor }) => gradeApproval.status(actor));
ep(
  R,
  "post",
  "/grade-approval/self-check",
  DEV,
  null,
  ({ actor }) => gradeApproval.selfCheck(actor),
  200,
);
ep(R, "post", "/grade-approval/runs", REC, runBody, ({ actor, body }) =>
  gradeApproval.record(actor, body),
);
ep(R, "get", "/grade-approval/runs", DEV, null, ({ actor, q }) =>
  gradeApproval.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/grade-approval/findings", DEV, null, ({ actor, q }) =>
  gradeApproval.findings(actor, q("status")),
);
ep(R, "get", "/grade-approval/details", DEV, null, ({ actor }) => gradeApproval.details(actor));
/* TST016 */
ep(R, "get", "/file-upload-security/status", DEV, null, ({ actor }) =>
  uploadSecurity.status(actor),
);
ep(
  R,
  "post",
  "/file-upload-security/self-check",
  DEV,
  null,
  ({ actor }) => uploadSecurity.selfCheck(actor),
  200,
);
ep(R, "post", "/file-upload-security/runs", REC, runBody, ({ actor, body }) =>
  uploadSecurity.record(actor, body),
);
ep(R, "get", "/file-upload-security/runs", DEV, null, ({ actor, q }) =>
  uploadSecurity.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/file-upload-security/findings", DEV, null, ({ actor, q }) =>
  uploadSecurity.findings(actor, q("status")),
);
ep(R, "get", "/file-upload-security/details", DEV, null, ({ actor }) =>
  uploadSecurity.details(actor),
);
/* TST017 */
ep(R, "get", "/notification-delivery/status", DEV, null, ({ actor }) => delivery.status(actor));
ep(
  R,
  "post",
  "/notification-delivery/self-check",
  DEV,
  null,
  ({ actor }) => delivery.selfCheck(actor),
  200,
);
ep(R, "post", "/notification-delivery/runs", REC, runBody, ({ actor, body }) =>
  delivery.record(actor, body),
);
ep(R, "get", "/notification-delivery/runs", DEV, null, ({ actor, q }) =>
  delivery.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/notification-delivery/findings", DEV, null, ({ actor, q }) =>
  delivery.findings(actor, q("status")),
);
ep(R, "get", "/notification-delivery/details", DEV, null, ({ actor }) => delivery.details(actor));
/* TST020 */
ep(R, "get", "/ai-access-control/status", DEV, null, ({ actor }) => aiAccess.status(actor));
ep(
  R,
  "post",
  "/ai-access-control/self-check",
  DEV,
  null,
  ({ actor }) => aiAccess.selfCheck(actor),
  200,
);
ep(R, "post", "/ai-access-control/runs", REC, runBody, ({ actor, body }) =>
  aiAccess.record(actor, body),
);
ep(R, "get", "/ai-access-control/runs", DEV, null, ({ actor, q }) =>
  aiAccess.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/ai-access-control/findings", DEV, null, ({ actor, q }) =>
  aiAccess.findings(actor, q("status")),
);
ep(R, "get", "/ai-access-control/details", DEV, null, ({ actor }) => aiAccess.details(actor));
/* TST021 */
ep(R, "get", "/data-privacy/status", DEV, null, ({ actor }) => privacy.status(actor));
ep(R, "post", "/data-privacy/self-check", DEV, null, ({ actor }) => privacy.selfCheck(actor), 200);
ep(R, "post", "/data-privacy/runs", REC, runBody, ({ actor, body }) => privacy.record(actor, body));
ep(R, "get", "/data-privacy/runs", DEV, null, ({ actor, q }) =>
  privacy.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/data-privacy/findings", DEV, null, ({ actor, q }) =>
  privacy.findings(actor, q("status")),
);
ep(R, "get", "/data-privacy/details", DEV, null, ({ actor }) => privacy.details(actor));
/* TST032 */
ep(R, "get", "/audit-log-integrity/status", DEV, null, ({ actor }) => auditIntegrity.status(actor));
ep(
  R,
  "post",
  "/audit-log-integrity/self-check",
  DEV,
  null,
  ({ actor }) => auditIntegrity.selfCheck(actor),
  200,
);
ep(R, "post", "/audit-log-integrity/runs", REC, runBody, ({ actor, body }) =>
  auditIntegrity.record(actor, body),
);
ep(R, "get", "/audit-log-integrity/runs", DEV, null, ({ actor, q }) =>
  auditIntegrity.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/audit-log-integrity/findings", DEV, null, ({ actor, q }) =>
  auditIntegrity.findings(actor, q("status")),
);
ep(R, "get", "/audit-log-integrity/details", DEV, null, ({ actor }) =>
  auditIntegrity.details(actor),
);
/* TST033 */
ep(R, "get", "/error-recovery/status", DEV, null, ({ actor }) => recovery.status(actor));
ep(
  R,
  "post",
  "/error-recovery/self-check",
  DEV,
  null,
  ({ actor }) => recovery.selfCheck(actor),
  200,
);
ep(R, "post", "/error-recovery/runs", REC, runBody, ({ actor, body }) =>
  recovery.record(actor, body),
);
ep(R, "get", "/error-recovery/runs", DEV, null, ({ actor, q }) =>
  recovery.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/error-recovery/findings", DEV, null, ({ actor, q }) =>
  recovery.findings(actor, q("status")),
);
ep(R, "get", "/error-recovery/details", DEV, null, ({ actor }) => recovery.details(actor));
/* TST034 */
ep(R, "get", "/data-import-validation/status", DEV, null, ({ actor }) =>
  importValidation.status(actor),
);
ep(
  R,
  "post",
  "/data-import-validation/self-check",
  DEV,
  null,
  ({ actor }) => importValidation.selfCheck(actor),
  200,
);
ep(R, "post", "/data-import-validation/runs", REC, runBody, ({ actor, body }) =>
  importValidation.record(actor, body),
);
ep(R, "get", "/data-import-validation/runs", DEV, null, ({ actor, q }) =>
  importValidation.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/data-import-validation/findings", DEV, null, ({ actor, q }) =>
  importValidation.findings(actor, q("status")),
);
ep(R, "get", "/data-import-validation/details", DEV, null, ({ actor }) =>
  importValidation.details(actor),
);
/* TST035 */
ep(R, "get", "/data-export-permissions/status", DEV, null, ({ actor }) =>
  exportPermissions.status(actor),
);
ep(
  R,
  "post",
  "/data-export-permissions/self-check",
  DEV,
  null,
  ({ actor }) => exportPermissions.selfCheck(actor),
  200,
);
ep(R, "post", "/data-export-permissions/runs", REC, runBody, ({ actor, body }) =>
  exportPermissions.record(actor, body),
);
ep(R, "get", "/data-export-permissions/runs", DEV, null, ({ actor, q }) =>
  exportPermissions.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/data-export-permissions/findings", DEV, null, ({ actor, q }) =>
  exportPermissions.findings(actor, q("status")),
);
ep(R, "get", "/data-export-permissions/details", DEV, null, ({ actor }) =>
  exportPermissions.details(actor),
);
/* TST040 */
ep(R, "get", "/release-readiness/status", DEV, null, ({ actor }) => release.status(actor));
ep(
  R,
  "post",
  "/release-readiness/self-check",
  DEV,
  null,
  ({ actor }) => release.selfCheck(actor),
  200,
);
ep(R, "post", "/release-readiness/runs", REC, runBody, ({ actor, body }) =>
  release.record(actor, body),
);
ep(R, "get", "/release-readiness/runs", DEV, null, ({ actor, q }) =>
  release.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/release-readiness/findings", DEV, null, ({ actor, q }) =>
  release.findings(actor, q("status")),
);
ep(R, "get", "/release-readiness/details", DEV, null, ({ actor }) => release.details(actor));
/* extras */
ep(R, "get", "/role-permission-matrix/matrix", DEV, null, ({ actor }) => roleMatrix.matrix(actor));
ep(R, "get", "/role-permission-matrix/coverage", DEV, null, ({ actor }) =>
  roleMatrix.coverage(actor),
);
ep(R, "get", "/audit-log-integrity/verify-stored", DEV, null, ({ actor, q }) =>
  auditIntegrity.verifyStored(actor, q("last") ? Number(q("last")) : undefined),
);
ep(R, "get", "/release-readiness/verdict", DEV, null, ({ actor }) => release.verdict(actor));
ep(
  R,
  "post",
  "/findings/:id/resolve",
  REC,
  null,
  ({ actor, id }) => release.resolveFinding(actor, id),
  200,
);
