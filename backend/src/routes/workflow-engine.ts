// B2 workflow engine routes — mounted inside workflowsRouter (/api/workflows). One group per engine feature.
//   WFL-002 stage approvers      PUT/GET /stages/:id/approvers
//   WFL-003 delegation           GET /my-delegations, GET /delegations, POST /delegations, POST /delegations/:id/revoke
//   WFL-004/DIR-026 thresholds   GET /definitions/:id/thresholds, GET /definitions/:id/thresholds/preview, POST /definitions/:id/thresholds
//   WFL-006 resubmission         GET /instances/returned-to-me, POST /instances/:id/resubmit
//   WFL-007 evidence             GET/POST /instances/:id/evidence, POST /evidence/:id/withdraw
//   WFL-008/009 deadlines        GET /performance, GET /overdue, POST /overdue/sweep, GET /overdue/sweeps, GET /escalations
//   WFL-010 history integrity    GET /instances/:id/integrity, GET /integrity/audit
//   WFL-011 versions             GET /definitions/catalogue, GET /definitions/:id/editor, GET /definitions/:id/versions, POST /definitions/:id/versions, GET /versions/compare
//   WFL-012 cancellation         POST /instances/:id/cancel
//   WFL-013 reversal             POST /instances/:id/reverse
//   case view                    GET /instances/:id/case, GET /instances/my-requests, GET /instances/search
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { setStageApprovers, listStageApprovers } from "../lib/wf-stage-approver-service.js";
import {
  allDelegations,
  createDelegation,
  myDelegations,
  revokeDelegation,
} from "../lib/wf-delegation-service.js";
import {
  previewRoute,
  saveBands,
  thresholdConfig,
} from "../lib/approval-threshold-config-service.js";
import { resubmit, returnedToMe } from "../lib/wf-resubmission-service.js";
import { addEvidence, listEvidence, removeEvidence } from "../lib/wf-evidence-service.js";
import { overdueList, runWorkflowSweep, sweepHistory } from "../lib/wf-deadline-service.js";
import { recentEscalations } from "../lib/wf-escalation-service.js";
import { performance as wfPerformance } from "../lib/wf-analytics-service.js";
import { verifyInstance, verifyRecent } from "../lib/wf-history-integrity-service.js";
import {
  compareVersions,
  definitionCatalogue,
  definitionForEditing,
  listVersions,
  publishVersion,
} from "../lib/wf-versioning-service.js";
import { cancelInstance } from "../lib/wf-cancellation-service.js";
import { reverseInstance } from "../lib/wf-compensation-service.js";
import { fullCase, myRequests, searchRequests } from "../lib/wf-case-service.js";

export const workflowEngineRouter = Router();

const ADMIN = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
const OVERSIGHT = [...ADMIN, "REGISTRAR", "QA_OFFICER", "AUDITOR"] as const;
const ROLE = z.string().min(3).max(40);

const stageBody = z.object({
  name: z.string().min(2),
  approverRole: ROLE,
  approverUserIds: z.array(z.string()).optional(),
  minAmount: z.number().min(0).nullable().optional(),
  maxAmount: z.number().min(0).nullable().optional(),
  requiredEvidence: z
    .array(z.object({ label: z.string().min(1).max(120), required: z.boolean().optional() }))
    .optional(),
  dueInHours: z.number().int().min(1).nullable().optional(),
  escalateAfterHours: z.number().int().min(1).nullable().optional(),
  escalateToRole: ROLE.nullable().optional(),
  allowResubmit: z.boolean().optional(),
  requireDistinctActor: z.boolean().optional(),
});
const dateBody = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)), "Enter a valid date")
  .transform((v) => new Date(v));

// WFL-011 — versions
ep(workflowEngineRouter, "get", "/definitions/catalogue", [], null, () => definitionCatalogue());
ep(workflowEngineRouter, "get", "/definitions/:id/editor", OVERSIGHT, null, ({ id }) =>
  definitionForEditing(id),
);
ep(workflowEngineRouter, "get", "/definitions/:id/versions", OVERSIGHT, null, ({ id }) =>
  listVersions(id),
);
ep(
  workflowEngineRouter,
  "post",
  "/definitions/:id/versions",
  ADMIN,
  z.object({
    stages: z.array(stageBody).min(1),
    changeNote: z.string().min(5),
    name: z.string().min(2).optional(),
    description: z.string().optional(),
    valueUnit: z.string().max(10).nullable().optional(),
  }),
  ({ actor, id, body }) => publishVersion(actor, id, body),
);
ep(workflowEngineRouter, "get", "/versions/compare", OVERSIGHT, null, ({ q }) =>
  compareVersions(q("from") ?? "", q("to") ?? ""),
);

// WFL-002 — named approvers
ep(workflowEngineRouter, "get", "/stages/:id/approvers", OVERSIGHT, null, ({ id }) =>
  listStageApprovers(id),
);
ep(
  workflowEngineRouter,
  "put",
  "/stages/:id/approvers",
  ADMIN,
  z.object({ userIds: z.array(z.string()).max(25) }),
  ({ actor, id, body }) => setStageApprovers(actor, id, body.userIds),
);

// WFL-003 — delegation (every approver may delegate their own approvals)
ep(workflowEngineRouter, "get", "/my-delegations", [], null, ({ actor }) => myDelegations(actor));
ep(workflowEngineRouter, "get", "/delegations", OVERSIGHT, null, ({ actor }) =>
  allDelegations(actor),
);
ep(
  workflowEngineRouter,
  "post",
  "/delegations",
  [],
  z.object({
    toUserId: z.string().min(1),
    definitionId: z.string().nullable().optional(),
    startsAt: dateBody,
    endsAt: dateBody,
    reason: z.string().min(3).max(300),
  }),
  ({ actor, body }) => createDelegation(actor, body),
);
ep(
  workflowEngineRouter,
  "post",
  "/delegations/:id/revoke",
  [],
  null,
  ({ actor, id }) => revokeDelegation(actor, id),
  200,
);

// WFL-004 / DIR-026 — thresholds
ep(workflowEngineRouter, "get", "/definitions/:id/thresholds", OVERSIGHT, null, ({ id }) =>
  thresholdConfig(id),
);
ep(
  workflowEngineRouter,
  "get",
  "/definitions/:id/thresholds/preview",
  OVERSIGHT,
  null,
  ({ id, q }) => previewRoute(id, Number(q("amount") ?? "0")),
);
ep(
  workflowEngineRouter,
  "post",
  "/definitions/:id/thresholds",
  ADMIN,
  z.object({
    bands: z
      .array(
        z.object({
          order: z.number().int().min(1),
          minAmount: z.number().min(0).nullable(),
          maxAmount: z.number().min(0).nullable(),
        }),
      )
      .min(1),
    valueUnit: z.string().max(10).optional(),
    changeNote: z.string().min(5),
  }),
  ({ actor, id, body }) => saveBands(actor, id, body.bands, body.valueUnit, body.changeNote),
);

// WFL-006 — resubmission
ep(workflowEngineRouter, "get", "/instances/returned-to-me", [], null, ({ actor }) =>
  returnedToMe(actor),
);
ep(
  workflowEngineRouter,
  "post",
  "/instances/:id/resubmit",
  [],
  z.object({ note: z.string().min(5).max(1000), amount: z.number().min(0).nullable().optional() }),
  ({ actor, id, body }) => resubmit(actor, id, body),
  200,
);

// WFL-007 — evidence
ep(workflowEngineRouter, "get", "/instances/:id/evidence", [], null, ({ id }) => listEvidence(id));
ep(
  workflowEngineRouter,
  "post",
  "/instances/:id/evidence",
  [],
  z.object({
    label: z.string().min(1).max(120),
    fileName: z.string().max(200).nullable().optional(),
    assetId: z.string().nullable().optional(),
    url: z.string().max(500).nullable().optional(),
    note: z.string().max(1000).nullable().optional(),
  }),
  ({ actor, id, body }) => addEvidence(actor, id, body),
);
ep(
  workflowEngineRouter,
  "post",
  "/evidence/:id/withdraw",
  [],
  null,
  ({ actor, id }) => removeEvidence(actor, id),
  200,
);

// WFL-008 / WFL-009 — deadlines and escalation
ep(workflowEngineRouter, "get", "/overdue", OVERSIGHT, null, ({ actor }) => overdueList(actor));
ep(workflowEngineRouter, "get", "/performance", OVERSIGHT, null, ({ q }) =>
  wfPerformance(Number(q("days")) || 90),
);
ep(
  workflowEngineRouter,
  "post",
  "/overdue/sweep",
  ADMIN,
  null,
  ({ actor }) => runWorkflowSweep(actor.id),
  200,
);
ep(workflowEngineRouter, "get", "/overdue/sweeps", OVERSIGHT, null, ({ actor }) =>
  sweepHistory(actor),
);
ep(workflowEngineRouter, "get", "/escalations", OVERSIGHT, null, ({ actor }) =>
  recentEscalations(actor),
);

// WFL-010 — history integrity
ep(workflowEngineRouter, "get", "/instances/:id/integrity", [], null, ({ id }) =>
  verifyInstance(id),
);
ep(workflowEngineRouter, "get", "/integrity/audit", OVERSIGHT, null, ({ actor }) =>
  verifyRecent(actor),
);

// WFL-012 / WFL-013 — cancel and reverse
ep(
  workflowEngineRouter,
  "post",
  "/instances/:id/cancel",
  [],
  z.object({ reason: z.string().min(5).max(500) }),
  ({ actor, id, body }) => cancelInstance(actor, id, body.reason),
  200,
);
ep(
  workflowEngineRouter,
  "post",
  "/instances/:id/reverse",
  ADMIN,
  z.object({ reason: z.string().min(10).max(500) }),
  ({ actor, id, body }) => reverseInstance(actor, id, body.reason),
  200,
);

// Case view
ep(workflowEngineRouter, "get", "/instances/my-requests", [], null, ({ actor }) =>
  myRequests(actor),
);
ep(workflowEngineRouter, "get", "/instances/search", OVERSIGHT, null, ({ q }) =>
  searchRequests(q("status"), q("q")),
);
ep(workflowEngineRouter, "get", "/instances/:id/case", [], null, ({ actor, id }) =>
  fullCase(actor, id),
);
