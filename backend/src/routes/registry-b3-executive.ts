// B3 executive routes — /api/registry-b3-executive. Principal and Deputy Principal desks; self-service lists are open to staff.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { staffDirectory } from "../lib/hr-common.js";
import * as trends from "../lib/exec-trends-service.js";
import * as delivery from "../lib/exec-delivery-service.js";
import * as budget from "../lib/exec-budget-service.js";
import * as risk from "../lib/exec-risk-service.js";
import * as perf from "../lib/exec-staff-performance-service.js";
import { overview } from "../lib/exec-overview-service.js";

export const registryB3ExecutiveRouter = Router();
const r = registryB3ExecutiveRouter;
const EXEC = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
const BUDGET = [...EXEC, "FINANCE_OFFICER", "ACCOUNTANT"] as const;
const STAFF = [
  ...EXEC,
  "QA_OFFICER",
  "AUDITOR",
  "REGISTRAR",
  "HR_OFFICER",
  "ADMISSIONS_OFFICER",
  "DEPARTMENT_HEAD",
  "PROGRAMME_COORDINATOR",
  "ICT_ADMIN",
  "FINANCE_OFFICER",
  "ACCOUNTANT",
  "EXAMINATION_OFFICER",
  "LIBRARIAN",
  "COUNSELLOR",
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "TRAINER",
] as const;
const text = (n: number) => z.string().trim().max(n);
const iso = z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Enter a valid date");
const yearOf = (q: (k: string) => string | undefined) =>
  Number(q("year") ?? new Date().getUTCFullYear());

ep(r, "get", "/people", STAFF, null, ({ q }) => staffDirectory(q("q") ?? ""));
ep(r, "get", "/overview", EXEC, null, ({ actor }) => overview(actor));

ep(r, "get", "/trends", EXEC, null, ({ actor, q }) => trends.trends(actor, q("programmeId")));
ep(r, "get", "/trends/targets", EXEC, null, ({ actor, q }) => trends.targets(actor, yearOf(q)));
ep(
  r,
  "post",
  "/trends/targets",
  EXEC,
  z.object({
    metric: z.string(),
    year: z.number().int(),
    target: z.number().int(),
    note: text(300).optional(),
  }),
  ({ actor, body }) => trends.setTarget(actor, body),
  200,
);

ep(r, "get", "/delivery", EXEC, null, ({ actor }) => delivery.delivery(actor));
ep(r, "get", "/retention", EXEC, null, ({ actor, q }) =>
  delivery.retention(actor, q("programmeId")),
);

ep(r, "get", "/budget/periods", BUDGET, null, ({ actor }) => budget.periods(actor));
ep(r, "get", "/budget", BUDGET, null, ({ actor, q }) => budget.board(actor, q("period") ?? ""));
ep(r, "get", "/budget/thresholds", BUDGET, null, ({ actor }) => budget.thresholds(actor));
ep(
  r,
  "post",
  "/budget/thresholds",
  BUDGET,
  z.object({
    warnPercent: z.number().int(),
    criticalPercent: z.number().int(),
    underPercent: z.number().int(),
  }),
  ({ actor, body }) => budget.setThresholds(actor, body),
  200,
);

ep(r, "get", "/risks/options", STAFF, null, () => risk.options());
ep(r, "get", "/risks", EXEC, null, ({ actor, q }) => risk.register(actor, q("status") ?? "active"));
ep(r, "get", "/risks/legacy", EXEC, null, ({ actor }) => risk.legacyEntries(actor));
ep(
  r,
  "post",
  "/risks/legacy/:id/adopt",
  EXEC,
  z.object({ reviewDate: iso }),
  ({ actor, id, body }) => risk.adoptLegacy(actor, id, body.reviewDate),
);
ep(
  r,
  "post",
  "/risks",
  EXEC,
  z.object({
    title: text(160),
    description: text(1500),
    category: z.string(),
    likelihood: z.number().int(),
    impact: z.number().int(),
    ownerId: z.string(),
    mitigation: text(1000).optional(),
    reviewDate: iso,
  }),
  ({ actor, body }) => risk.addRisk(actor, body),
);
ep(r, "get", "/risks/my-actions", STAFF, null, ({ actor }) => risk.myActions(actor));
ep(
  r,
  "post",
  "/risks/actions/:id/finish",
  STAFF,
  z.object({ to: z.enum(["done", "cancelled"]), outcome: text(500) }),
  ({ actor, id, body }) => risk.finishAction(actor, id, body.to, body.outcome),
  200,
);
ep(r, "get", "/risks/:id", EXEC, null, ({ actor, id }) => risk.detail(actor, id));
ep(
  r,
  "post",
  "/risks/:id/rescore",
  EXEC,
  z.object({
    likelihood: z.number().int(),
    impact: z.number().int(),
    reason: text(500),
    reviewDate: iso.optional(),
  }),
  ({ actor, id, body }) => risk.rescore(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/risks/:id/status",
  EXEC,
  z.object({ to: z.enum(["treating", "accepted"]) }),
  ({ actor, id, body }) => risk.setStatus(actor, id, body.to),
  200,
);
ep(
  r,
  "post",
  "/risks/:id/close",
  EXEC,
  z.object({ note: text(500) }),
  ({ actor, id, body }) => risk.closeRisk(actor, id, body.note),
  200,
);
ep(
  r,
  "post",
  "/risks/:id/actions",
  EXEC,
  z.object({ title: text(200), detail: text(500).optional(), ownerId: z.string(), dueDate: iso }),
  ({ actor, id, body }) => risk.addAction(actor, id, body),
);
ep(r, "get", "/incidents", EXEC, null, ({ actor, q }) =>
  risk.incidents(actor, q("status") ?? "open"),
);
ep(
  r,
  "post",
  "/incidents",
  STAFF,
  z.object({
    title: text(160),
    description: text(1500),
    category: z.string(),
    severity: z.string(),
    occurredAt: iso,
    riskId: z.string().nullable().optional(),
  }),
  ({ actor, body }) => risk.reportIncident(actor, body),
);
ep(
  r,
  "post",
  "/incidents/:id/step",
  EXEC,
  z.object({
    action: z.enum(["note", "escalate", "resolve"]),
    note: text(800),
    riskId: z.string().nullable().optional(),
  }),
  ({ actor, id, body }) => risk.incidentStep(actor, id, body.action, body.note, body.riskId),
  200,
);

ep(r, "get", "/staff-performance/options", EXEC, null, () => perf.options());
ep(r, "get", "/staff-performance", EXEC, null, ({ actor, q }) =>
  perf.aggregates(actor, q("cycleId")),
);
ep(r, "get", "/training", EXEC, null, ({ actor, q }) => perf.plan(actor, q("status") ?? "open"));
ep(
  r,
  "post",
  "/training",
  EXEC,
  z.object({
    staffUserId: z.string(),
    title: text(200),
    theme: z.string(),
    source: z.string(),
    ownerId: z.string(),
    dueDate: iso,
    note: text(500).optional(),
  }),
  ({ actor, body }) => perf.addPlanItem(actor, body),
);
ep(r, "get", "/training/mine", STAFF, null, ({ actor }) => perf.myTraining(actor));
ep(
  r,
  "post",
  "/training/:id/move",
  STAFF,
  z.object({ to: z.string() }),
  ({ actor, id, body }) => perf.move(actor, id, body.to),
  200,
);
