// B3 workflow routes — /api/registry-b3-workflow.
//   DIR-026 threshold history   GET /thresholds/{workflows,history,denials,current/:id}
//   WFL-013 reversal follow-up  GET /follow-ups, /follow-ups/summary; POST /follow-ups/:id/{retry,handled}
//   DIR-025 delegation limits   GET /delegation-limits, /delegation-limits/{breaches,categories,mine}; POST /delegation-limits, /delegation-limits/:id/remove
//   DIR-018 policy approvals    GET /policies, /policies/{summary,workflows}, /policies/:id; POST /policies, /policies/:id/{edit,submit,publish,retire,reopen}
//   ROOT-030 chain integrity    GET /integrity/{summary,findings}; POST /integrity/scan, /integrity/findings/:id/handle
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { staffDirectory } from "../lib/hr-common.js";
import {
  bandsOfDefinition,
  capabilityDenials,
  currentBands,
  thresholdHistory,
  workflowChoices,
} from "../lib/wf-threshold-history-service.js";
import {
  followUpQueue,
  followUpSummary,
  markHandled,
  retryCompensation,
} from "../lib/wf-compensation-dispatch-service.js";
import {
  breachLog,
  categoriesInUse,
  listLimits,
  myLimit,
  removeLimit,
  setLimit,
} from "../lib/wf-delegation-limit-service.js";
import {
  approvalWorkflows,
  createPolicy,
  editPolicy,
  listPolicies,
  policyDetail,
  policySummary,
  publishPolicy,
  reopenForReview,
  retirePolicy,
  submitPolicy,
} from "../lib/wf-policy-service.js";
import {
  handleFinding,
  integritySummary,
  listFindings,
  scanChains,
} from "../lib/wf-chain-integrity-service.js";
import { POLICY_CATEGORIES } from "../lib/wf-policy-rules.js";

export const registryB3WorkflowRouter = Router();
const r = registryB3WorkflowRouter;
const EXEC = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
const OVERSEE = [...EXEC, "AUDITOR", "QA_OFFICER"] as const;
const POLICY_ROLES = [
  ...EXEC,
  "QA_OFFICER",
  "REGISTRAR",
  "HR_OFFICER",
  "ICT_ADMIN",
  "DEPARTMENT_HEAD",
  "AUDITOR",
] as const;
const DELEGATORS = [
  ...POLICY_ROLES,
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "EXAMINATION_OFFICER",
  "PROGRAMME_COORDINATOR",
  "ADMISSIONS_OFFICER",
] as const;
const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) ? Number(v) : d);

ep(r, "get", "/people", EXEC, null, ({ q }) => staffDirectory(q("q") ?? ""));

// DIR-026
ep(r, "get", "/thresholds/workflows", OVERSEE, null, () => workflowChoices());
ep(r, "get", "/thresholds/history", OVERSEE, null, ({ q }) =>
  thresholdHistory({ definitionId: q("definitionId"), days: num(q("days"), 365) }),
);
ep(r, "get", "/thresholds/denials", OVERSEE, null, ({ q }) =>
  capabilityDenials(num(q("days"), 90)),
);
ep(
  r,
  "get",
  "/thresholds/current/:id",
  OVERSEE,
  null,
  async ({ id }) => (await bandsOfDefinition(id)) ?? currentBands(id),
);

// WFL-013
ep(r, "get", "/follow-ups", EXEC, null, ({ q }) => followUpQueue(q("status") ?? "open"));
ep(r, "get", "/follow-ups/summary", EXEC, null, () => followUpSummary());
ep(
  r,
  "post",
  "/follow-ups/:id/retry",
  EXEC,
  null,
  ({ actor, id }) => retryCompensation(actor, id),
  200,
);
ep(
  r,
  "post",
  "/follow-ups/:id/handled",
  EXEC,
  z.object({ note: z.string().max(1000) }),
  ({ actor, id, body }) => markHandled(actor, id, body.note),
  200,
);

// DIR-025
ep(r, "get", "/delegation-limits", EXEC, null, () => listLimits());
ep(r, "get", "/delegation-limits/breaches", EXEC, null, ({ q }) => breachLog(num(q("days"), 90)));
ep(r, "get", "/delegation-limits/categories", EXEC, null, () => categoriesInUse());
ep(r, "get", "/delegation-limits/mine", DELEGATORS, null, ({ actor }) => myLimit(actor));
ep(
  r,
  "post",
  "/delegation-limits",
  EXEC,
  z.object({
    scope: z.enum(["default", "role", "user"]),
    role: z.string().max(40).nullable().optional(),
    userId: z.string().nullable().optional(),
    maxAmount: z.number().min(0).nullable().optional(),
    maxDays: z.number().int().min(1).max(365).nullable().optional(),
    blockedCategories: z.array(z.string().max(60)).max(30),
    reason: z.string().max(500),
  }),
  ({ actor, body }) => setLimit(actor, body),
);
ep(
  r,
  "post",
  "/delegation-limits/:id/remove",
  EXEC,
  null,
  ({ actor, id }) => removeLimit(actor, id),
  200,
);

// DIR-018
const policyBody = z.object({
  title: z.string().max(160),
  category: z.enum(POLICY_CATEGORIES),
  summary: z.string().max(2000),
  documentUrl: z.string().max(500),
  reviewEveryMonths: z.number().int().min(1).max(60),
});
ep(r, "get", "/policies", POLICY_ROLES, null, ({ q }) =>
  listPolicies({ status: q("status"), category: q("category"), q: q("q") }),
);
ep(r, "get", "/policies/summary", POLICY_ROLES, null, () => policySummary());
ep(r, "get", "/policies/workflows", POLICY_ROLES, null, () => approvalWorkflows());
ep(r, "get", "/policies/:id", POLICY_ROLES, null, ({ id }) => policyDetail(id));
ep(r, "post", "/policies", POLICY_ROLES, policyBody, ({ actor, body }) =>
  createPolicy(actor, body),
);
ep(
  r,
  "post",
  "/policies/:id/edit",
  POLICY_ROLES,
  policyBody,
  ({ actor, id, body }) => editPolicy(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/policies/:id/submit",
  POLICY_ROLES,
  z.object({ definitionId: z.string().min(1) }),
  ({ actor, id, body }) => submitPolicy(actor, id, body.definitionId),
  200,
);
ep(
  r,
  "post",
  "/policies/:id/publish",
  EXEC,
  null,
  ({ actor, id }) => publishPolicy(actor, id),
  200,
);
ep(
  r,
  "post",
  "/policies/:id/retire",
  EXEC,
  z.object({ reason: z.string().max(500) }),
  ({ actor, id, body }) => retirePolicy(actor, id, body.reason),
  200,
);
ep(
  r,
  "post",
  "/policies/:id/reopen",
  POLICY_ROLES,
  z.object({ definitionId: z.string().min(1) }),
  ({ actor, id, body }) => reopenForReview(actor, id, body.definitionId),
  200,
);

// ROOT-030
ep(r, "get", "/integrity/summary", OVERSEE, null, () => integritySummary());
ep(r, "get", "/integrity/findings", OVERSEE, null, ({ q }) =>
  listFindings({ status: q("status"), kind: q("kind"), severity: q("severity") }),
);
ep(
  r,
  "post",
  "/integrity/scan",
  ["PRINCIPAL", "AUDITOR", "SUPER_ADMIN"],
  z.object({ days: z.number().int().min(1).max(365).optional() }),
  ({ actor, body }) => scanChains(actor, body.days ?? 30),
  200,
);
ep(
  r,
  "post",
  "/integrity/findings/:id/handle",
  ["PRINCIPAL", "AUDITOR", "SUPER_ADMIN"],
  z.object({
    to: z.enum(["acknowledged", "resolved", "dismissed"]),
    note: z.string().max(1000).default(""),
  }),
  ({ actor, id, body }) => handleFinding(actor, id, body.to, body.note),
  200,
);
