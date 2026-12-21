// A46 TST — mounted at /api/registry-tst46. One status route set per new test pack (status, self-check, record a run, history, findings, details) plus the few pack-specific tools: route-map journey check, source scans, load and drill verdicts, user-acceptance results.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as e2e from "../lib/tests-end-to-end-service.js";
import * as examWf from "../lib/tests-examination-workflow-service.js";
import * as compWf from "../lib/tests-competency-workflow-service.js";
import * as aiFail from "../lib/tests-ai-provider-failure-service.js";
import * as backup from "../lib/tests-backup-restoration-service.js";
import * as a11y from "../lib/tests-accessibility-service.js";
import * as mobile from "../lib/tests-mobile-responsiveness-service.js";
import * as xbrowser from "../lib/tests-cross-browser-service.js";
import * as lowBw from "../lib/tests-low-bandwidth-service.js";
import * as load from "../lib/tests-concurrent-user-load-service.js";
import * as peak from "../lib/tests-examination-peak-load-service.js";
import * as sec from "../lib/tests-security-vulnerability-service.js";
import * as dr from "../lib/tests-disaster-recovery-service.js";
import * as perf from "../lib/tests-performance-regression-service.js";
import * as uat from "../lib/tests-user-acceptance-service.js";

export const registryTst46Router = Router();
const R = registryTst46Router;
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
const files = z.object({
  files: z.array(z.object({ file: z.string().max(200), src: z.string().max(400_000) })).max(200),
});
/* TST004 */
ep(R, "get", "/end-to-end/status", DEV, null, ({ actor }) => e2e.status(actor));
ep(R, "post", "/end-to-end/self-check", DEV, null, ({ actor }) => e2e.selfCheck(actor), 200);
ep(R, "post", "/end-to-end/runs", REC, runBody, ({ actor, body }) => e2e.record(actor, body));
ep(R, "get", "/end-to-end/runs", DEV, null, ({ actor, q }) =>
  e2e.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/end-to-end/findings", DEV, null, ({ actor, q }) => e2e.findings(actor, q("status")));
ep(R, "get", "/end-to-end/details", DEV, null, ({ actor }) => e2e.details(actor));
/* TST012 */
ep(R, "get", "/examination-workflow/status", DEV, null, ({ actor }) => examWf.status(actor));
ep(
  R,
  "post",
  "/examination-workflow/self-check",
  DEV,
  null,
  ({ actor }) => examWf.selfCheck(actor),
  200,
);
ep(R, "post", "/examination-workflow/runs", REC, runBody, ({ actor, body }) =>
  examWf.record(actor, body),
);
ep(R, "get", "/examination-workflow/runs", DEV, null, ({ actor, q }) =>
  examWf.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/examination-workflow/findings", DEV, null, ({ actor, q }) =>
  examWf.findings(actor, q("status")),
);
ep(R, "get", "/examination-workflow/details", DEV, null, ({ actor }) => examWf.details(actor));
/* TST015 */
ep(R, "get", "/competency-workflow/status", DEV, null, ({ actor }) => compWf.status(actor));
ep(
  R,
  "post",
  "/competency-workflow/self-check",
  DEV,
  null,
  ({ actor }) => compWf.selfCheck(actor),
  200,
);
ep(R, "post", "/competency-workflow/runs", REC, runBody, ({ actor, body }) =>
  compWf.record(actor, body),
);
ep(R, "get", "/competency-workflow/runs", DEV, null, ({ actor, q }) =>
  compWf.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/competency-workflow/findings", DEV, null, ({ actor, q }) =>
  compWf.findings(actor, q("status")),
);
ep(R, "get", "/competency-workflow/details", DEV, null, ({ actor }) => compWf.details(actor));
/* TST019 */
ep(R, "get", "/ai-provider-failure/status", DEV, null, ({ actor }) => aiFail.status(actor));
ep(
  R,
  "post",
  "/ai-provider-failure/self-check",
  DEV,
  null,
  ({ actor }) => aiFail.selfCheck(actor),
  200,
);
ep(R, "post", "/ai-provider-failure/runs", REC, runBody, ({ actor, body }) =>
  aiFail.record(actor, body),
);
ep(R, "get", "/ai-provider-failure/runs", DEV, null, ({ actor, q }) =>
  aiFail.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/ai-provider-failure/findings", DEV, null, ({ actor, q }) =>
  aiFail.findings(actor, q("status")),
);
ep(R, "get", "/ai-provider-failure/details", DEV, null, ({ actor }) => aiFail.details(actor));
/* TST022 */
ep(R, "get", "/backup-restoration/status", DEV, null, ({ actor }) => backup.status(actor));
ep(
  R,
  "post",
  "/backup-restoration/self-check",
  DEV,
  null,
  ({ actor }) => backup.selfCheck(actor),
  200,
);
ep(R, "post", "/backup-restoration/runs", REC, runBody, ({ actor, body }) =>
  backup.record(actor, body),
);
ep(R, "get", "/backup-restoration/runs", DEV, null, ({ actor, q }) =>
  backup.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/backup-restoration/findings", DEV, null, ({ actor, q }) =>
  backup.findings(actor, q("status")),
);
ep(R, "get", "/backup-restoration/details", DEV, null, ({ actor }) => backup.details(actor));
/* TST023 */
ep(R, "get", "/accessibility/status", DEV, null, ({ actor }) => a11y.status(actor));
ep(R, "post", "/accessibility/self-check", DEV, null, ({ actor }) => a11y.selfCheck(actor), 200);
ep(R, "post", "/accessibility/runs", REC, runBody, ({ actor, body }) => a11y.record(actor, body));
ep(R, "get", "/accessibility/runs", DEV, null, ({ actor, q }) =>
  a11y.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/accessibility/findings", DEV, null, ({ actor, q }) =>
  a11y.findings(actor, q("status")),
);
ep(R, "get", "/accessibility/details", DEV, null, ({ actor }) => a11y.details(actor));
/* TST024 */
ep(R, "get", "/mobile-responsiveness/status", DEV, null, ({ actor }) => mobile.status(actor));
ep(
  R,
  "post",
  "/mobile-responsiveness/self-check",
  DEV,
  null,
  ({ actor }) => mobile.selfCheck(actor),
  200,
);
ep(R, "post", "/mobile-responsiveness/runs", REC, runBody, ({ actor, body }) =>
  mobile.record(actor, body),
);
ep(R, "get", "/mobile-responsiveness/runs", DEV, null, ({ actor, q }) =>
  mobile.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/mobile-responsiveness/findings", DEV, null, ({ actor, q }) =>
  mobile.findings(actor, q("status")),
);
ep(R, "get", "/mobile-responsiveness/details", DEV, null, ({ actor }) => mobile.details(actor));
/* TST025 */
ep(R, "get", "/cross-browser/status", DEV, null, ({ actor }) => xbrowser.status(actor));
ep(
  R,
  "post",
  "/cross-browser/self-check",
  DEV,
  null,
  ({ actor }) => xbrowser.selfCheck(actor),
  200,
);
ep(R, "post", "/cross-browser/runs", REC, runBody, ({ actor, body }) =>
  xbrowser.record(actor, body),
);
ep(R, "get", "/cross-browser/runs", DEV, null, ({ actor, q }) =>
  xbrowser.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/cross-browser/findings", DEV, null, ({ actor, q }) =>
  xbrowser.findings(actor, q("status")),
);
ep(R, "get", "/cross-browser/details", DEV, null, ({ actor }) => xbrowser.details(actor));
/* TST026 */
ep(R, "get", "/low-bandwidth/status", DEV, null, ({ actor }) => lowBw.status(actor));
ep(R, "post", "/low-bandwidth/self-check", DEV, null, ({ actor }) => lowBw.selfCheck(actor), 200);
ep(R, "post", "/low-bandwidth/runs", REC, runBody, ({ actor, body }) => lowBw.record(actor, body));
ep(R, "get", "/low-bandwidth/runs", DEV, null, ({ actor, q }) =>
  lowBw.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/low-bandwidth/findings", DEV, null, ({ actor, q }) =>
  lowBw.findings(actor, q("status")),
);
ep(R, "get", "/low-bandwidth/details", DEV, null, ({ actor }) => lowBw.details(actor));
/* TST027 */
ep(R, "get", "/concurrent-user-load/status", DEV, null, ({ actor }) => load.status(actor));
ep(
  R,
  "post",
  "/concurrent-user-load/self-check",
  DEV,
  null,
  ({ actor }) => load.selfCheck(actor),
  200,
);
ep(R, "post", "/concurrent-user-load/runs", REC, runBody, ({ actor, body }) =>
  load.record(actor, body),
);
ep(R, "get", "/concurrent-user-load/runs", DEV, null, ({ actor, q }) =>
  load.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/concurrent-user-load/findings", DEV, null, ({ actor, q }) =>
  load.findings(actor, q("status")),
);
ep(R, "get", "/concurrent-user-load/details", DEV, null, ({ actor }) => load.details(actor));
/* TST028 */
ep(R, "get", "/examination-peak-load/status", DEV, null, ({ actor }) => peak.status(actor));
ep(
  R,
  "post",
  "/examination-peak-load/self-check",
  DEV,
  null,
  ({ actor }) => peak.selfCheck(actor),
  200,
);
ep(R, "post", "/examination-peak-load/runs", REC, runBody, ({ actor, body }) =>
  peak.record(actor, body),
);
ep(R, "get", "/examination-peak-load/runs", DEV, null, ({ actor, q }) =>
  peak.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/examination-peak-load/findings", DEV, null, ({ actor, q }) =>
  peak.findings(actor, q("status")),
);
ep(R, "get", "/examination-peak-load/details", DEV, null, ({ actor }) => peak.details(actor));
/* TST036 */
ep(R, "get", "/security-vulnerability/status", DEV, null, ({ actor }) => sec.status(actor));
ep(
  R,
  "post",
  "/security-vulnerability/self-check",
  DEV,
  null,
  ({ actor }) => sec.selfCheck(actor),
  200,
);
ep(R, "post", "/security-vulnerability/runs", REC, runBody, ({ actor, body }) =>
  sec.record(actor, body),
);
ep(R, "get", "/security-vulnerability/runs", DEV, null, ({ actor, q }) =>
  sec.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/security-vulnerability/findings", DEV, null, ({ actor, q }) =>
  sec.findings(actor, q("status")),
);
ep(R, "get", "/security-vulnerability/details", DEV, null, ({ actor }) => sec.details(actor));
/* TST037 */
ep(R, "get", "/disaster-recovery/status", DEV, null, ({ actor }) => dr.status(actor));
ep(R, "post", "/disaster-recovery/self-check", DEV, null, ({ actor }) => dr.selfCheck(actor), 200);
ep(R, "post", "/disaster-recovery/runs", REC, runBody, ({ actor, body }) => dr.record(actor, body));
ep(R, "get", "/disaster-recovery/runs", DEV, null, ({ actor, q }) =>
  dr.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/disaster-recovery/findings", DEV, null, ({ actor, q }) =>
  dr.findings(actor, q("status")),
);
ep(R, "get", "/disaster-recovery/details", DEV, null, ({ actor }) => dr.details(actor));
/* TST038 */
ep(R, "get", "/performance-regression/status", DEV, null, ({ actor }) => perf.status(actor));
ep(
  R,
  "post",
  "/performance-regression/self-check",
  DEV,
  null,
  ({ actor }) => perf.selfCheck(actor),
  200,
);
ep(R, "post", "/performance-regression/runs", REC, runBody, ({ actor, body }) =>
  perf.record(actor, body),
);
ep(R, "get", "/performance-regression/runs", DEV, null, ({ actor, q }) =>
  perf.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/performance-regression/findings", DEV, null, ({ actor, q }) =>
  perf.findings(actor, q("status")),
);
ep(R, "get", "/performance-regression/details", DEV, null, ({ actor }) => perf.details(actor));
/* TST039 */
ep(R, "get", "/user-acceptance/status", DEV, null, ({ actor }) => uat.status(actor));
ep(R, "post", "/user-acceptance/self-check", DEV, null, ({ actor }) => uat.selfCheck(actor), 200);
ep(R, "post", "/user-acceptance/runs", REC, runBody, ({ actor, body }) => uat.record(actor, body));
ep(R, "get", "/user-acceptance/runs", DEV, null, ({ actor, q }) =>
  uat.history(actor, q("limit") ? Number(q("limit")) : undefined),
);
ep(R, "get", "/user-acceptance/findings", DEV, null, ({ actor, q }) =>
  uat.findings(actor, q("status")),
);
ep(R, "get", "/user-acceptance/details", DEV, null, ({ actor }) => uat.details(actor));
/* pack-specific tools */
ep(
  R,
  "post",
  "/end-to-end/check-routes",
  DEV,
  z.object({ routeLines: z.array(z.string().max(300)).max(5000) }),
  async ({ body }) => e2e.journeysAgainstRoutes(body.routeLines),
  200,
);
ep(
  R,
  "post",
  "/accessibility/scan",
  DEV,
  files,
  async ({ actor, body }) => a11y.scanSources(actor, body.files as never),
  200,
);
ep(
  R,
  "post",
  "/security-vulnerability/scan",
  DEV,
  files,
  async ({ actor, body }) => sec.scanSources(actor, body.files as never),
  200,
);
ep(
  R,
  "post",
  "/concurrent-user-load/judge",
  DEV,
  z.object({
    users: z.number().int(),
    durationSec: z.number(),
    requests: z.number().int(),
    errors: z.number().int(),
    p50: z.number(),
    p95: z.number(),
    p99: z.number(),
    rps: z.number(),
  }),
  async ({ actor, body }) => load.judge(actor, body),
  200,
);
ep(
  R,
  "post",
  "/disaster-recovery/judge-drill",
  DEV,
  z.object({
    startedAt: z.string().datetime(),
    restoredAt: z.string().datetime(),
    dataLossMinutes: z.number(),
  }),
  async ({ actor, body }) =>
    dr.judgeDrill(actor, {
      startedAt: new Date(body.startedAt),
      restoredAt: new Date(body.restoredAt),
      dataLossMinutes: body.dataLossMinutes,
    }),
  200,
);
ep(R, "get", "/performance-regression/timings", DEV, null, async ({ actor }) =>
  perf.timings(actor),
);
ep(
  R,
  "post",
  "/user-acceptance/results",
  [
    "STUDENT",
    "TRAINER",
    "REGISTRAR",
    "EXAMINATION_OFFICER",
    "SUPER_ADMIN",
    "ICT_ADMIN",
    "QA_OFFICER",
  ],
  z.object({
    scenarioId: z.string().max(60),
    outcome: z.enum(["pass", "fail", "blocked"]),
    note: z.string().max(1000).optional(),
  }),
  async ({ actor, body }) => uat.recordResult(actor, body),
);
ep(R, "get", "/user-acceptance/summary", DEV, null, async ({ actor }) => uat.summary(actor));
ep(
  R,
  "get",
  "/user-acceptance/scenarios",
  [
    "STUDENT",
    "TRAINER",
    "REGISTRAR",
    "EXAMINATION_OFFICER",
    "SUPER_ADMIN",
    "ICT_ADMIN",
    "QA_OFFICER",
    "AUDITOR",
    "PRINCIPAL",
  ],
  null,
  async ({ actor }) => uat.scenarios(actor),
);
