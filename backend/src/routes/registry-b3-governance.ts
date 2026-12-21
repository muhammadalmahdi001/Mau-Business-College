// B3 governance routes — /api/registry-b3-governance. The services apply the business-record gate; routes only narrow by role.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { staffDirectory } from "../lib/hr-common.js";
import * as reports from "../lib/gov-report-register-service.js";
import * as boundary from "../lib/gov-boundary-service.js";
import * as reviews from "../lib/gov-policy-review-service.js";
import * as restricted from "../lib/gov-restricted-report-service.js";
import * as regulatory from "../lib/gov-regulatory-service.js";
import * as perf from "../lib/gov-performance-service.js";
import * as access from "../lib/gov-board-access-service.js";

export const registryB3GovernanceRouter = Router();
const r = registryB3GovernanceRouter;
const EXEC = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
const BOARD = [...EXEC, "BOARD_MEMBER"] as const;
const AUTHORS = [...EXEC, "QA_OFFICER", "REGISTRAR", "HR_OFFICER", "ADMISSIONS_OFFICER"] as const;
const OVERSEE = [...EXEC, "QA_OFFICER", "AUDITOR", "BOARD_MEMBER"] as const;
const STAFF = [
  ...EXEC,
  "BOARD_MEMBER",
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

ep(r, "get", "/people", STAFF, null, ({ q }) => staffDirectory(q("q") ?? ""));

// BRD-011 reports register, BRD-021 boundary
const draft = z.object({
  title: text(160),
  category: z.string(),
  period: text(60),
  summary: text(1500),
  fileUrl: text(400).nullable().optional(),
  content: z.record(z.unknown()).nullable().optional(),
});
ep(r, "get", "/reports/categories", OVERSEE, null, () => reports.categories());
ep(r, "get", "/reports", OVERSEE, null, ({ actor, q }) => reports.register(actor, q("status")));
ep(r, "get", "/reports/library", BOARD, null, ({ actor }) => reports.boardLibrary(actor));
ep(r, "post", "/reports", AUTHORS, draft, ({ actor, body }) => reports.create(actor, body));
ep(
  r,
  "post",
  "/reports/:id/edit",
  AUTHORS,
  draft,
  ({ actor, id, body }) => reports.edit(actor, id, body),
  200,
);
ep(r, "post", "/reports/:id/new-version", AUTHORS, null, ({ actor, id }) =>
  reports.newVersion(actor, id),
);
ep(
  r,
  "post",
  "/reports/:id/submit",
  AUTHORS,
  null,
  ({ actor, id }) => reports.submit(actor, id),
  200,
);
ep(
  r,
  "post",
  "/reports/:id/decide",
  EXEC,
  z.object({ decision: z.enum(["approve", "reject"]), note: text(500) }),
  ({ actor, id, body }) => reports.decide(actor, id, body.decision, body.note),
  200,
);
ep(
  r,
  "post",
  "/reports/:id/withdraw",
  EXEC,
  z.object({ reason: text(500) }),
  ({ actor, id, body }) => reports.withdraw(actor, id, body.reason),
  200,
);
ep(r, "get", "/reports/:id/versions", OVERSEE, null, ({ actor, id }) =>
  reports.versionsOf(actor, id),
);
ep(r, "get", "/reports/:id/scans", OVERSEE, null, ({ actor, id }) =>
  reports.scanHistory(actor, id),
);
ep(
  r,
  "post",
  "/boundary/check",
  AUTHORS,
  z.object({
    title: text(160).optional(),
    summary: text(1500).optional(),
    content: z.record(z.unknown()).nullable().optional(),
  }),
  ({ actor, body }) => boundary.checkDraft(actor, body),
  200,
);
ep(r, "get", "/boundary/scans", OVERSEE, null, ({ actor, q }) =>
  boundary.recentScans(actor, q("problems") === "1"),
);

// BRD-016 policy reviews
ep(r, "get", "/policy-reviews/options", STAFF, null, () => reviews.options());
ep(r, "get", "/policy-reviews/policies", OVERSEE, null, ({ actor }) =>
  reviews.policyChoices(actor),
);
ep(r, "get", "/policy-reviews", OVERSEE, null, ({ actor, q }) => reviews.board(actor, q("band")));
ep(r, "get", "/policy-reviews/mine", STAFF, null, ({ actor }) => reviews.mine(actor));
ep(
  r,
  "post",
  "/policy-reviews",
  EXEC,
  z.object({
    policyDocumentId: z.string().nullable().optional(),
    policyTitle: text(160).optional(),
    ownerId: z.string(),
    cycleMonths: z.number().int().min(1).max(60),
    nextReviewAt: iso,
  }),
  ({ actor, body }) => reviews.schedule(actor, body),
);
ep(
  r,
  "post",
  "/policy-reviews/:id/outcome",
  STAFF,
  z.object({ outcome: z.enum(["reaffirmed", "revised", "retired"]), note: text(1000) }),
  ({ actor, id, body }) => reviews.recordOutcome(actor, id, body),
  200,
);
ep(r, "get", "/policy-reviews/:id/history", OVERSEE, null, ({ actor, id }) =>
  reviews.history(actor, id),
);

// BRD-019 restricted executive reports
ep(r, "get", "/restricted/classes", BOARD, null, () => restricted.classes());
ep(r, "get", "/restricted", BOARD, null, ({ actor }) => restricted.library(actor));
ep(
  r,
  "post",
  "/restricted",
  EXEC,
  z.object({
    title: text(160),
    classification: z.string(),
    summary: text(800),
    fileUrl: text(400),
  }),
  ({ actor, body }) => restricted.publish(actor, body),
);
ep(
  r,
  "post",
  "/restricted/:id/open",
  STAFF,
  null,
  ({ actor, id }) => restricted.open(actor, id),
  200,
);
ep(
  r,
  "post",
  "/restricted/:id/withdraw",
  EXEC,
  null,
  ({ actor, id }) => restricted.withdraw(actor, id),
  200,
);
ep(
  r,
  "post",
  "/restricted/:id/grant",
  EXEC,
  z.object({ userId: z.string(), reason: text(500), days: z.number().int().min(1).max(90) }),
  ({ actor, id, body }) => restricted.grant(actor, id, body),
);
ep(
  r,
  "post",
  "/restricted/grants/:id/revoke",
  EXEC,
  null,
  ({ actor, id }) => restricted.revoke(actor, id),
  200,
);
ep(r, "get", "/restricted/:id/readers", EXEC, null, ({ actor, id }) =>
  restricted.readers(actor, id),
);

// DIR-016 regulatory deadlines
// B4 fix: the screen is open to the Registrar, QA officer and board members (role-access.ts) but these reads were OVERSEE-only, so it showed 403s.
const REGWATCH = [...OVERSEE, "BOARD_MEMBER", "QA_OFFICER", "REGISTRAR"] as const;
ep(r, "get", "/regulatory/options", REGWATCH, null, () => regulatory.options());
ep(r, "get", "/regulatory", REGWATCH, null, ({ actor, q }) =>
  regulatory.calendar(actor, q("status") ?? "open"),
);
ep(r, "get", "/regulatory/mine", STAFF, null, ({ actor }) => regulatory.mine(actor));
ep(
  r,
  "post",
  "/regulatory",
  EXEC,
  z.object({
    regulator: text(80),
    obligation: text(300),
    dueDate: iso,
    recurrence: z.string(),
    ownerId: z.string(),
  }),
  ({ actor, body }) => regulatory.create(actor, body),
);
ep(
  r,
  "post",
  "/regulatory/:id/close",
  STAFF,
  z.object({
    to: z.enum(["submitted", "waived"]),
    note: text(500),
    evidenceUrl: text(400).nullable().optional(),
  }),
  ({ actor, id, body }) => regulatory.close(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/regulatory/:id/reassign",
  EXEC,
  z.object({ ownerId: z.string() }),
  ({ actor, id, body }) => regulatory.reassign(actor, id, body.ownerId),
  200,
);
ep(r, "get", "/regulatory/:id/history", REGWATCH, null, ({ actor, id }) =>
  regulatory.history(actor, id),
);
ep(
  r,
  "post",
  "/regulatory/escalate",
  EXEC,
  null,
  ({ actor }) => regulatory.escalateDue(actor),
  200,
);

// DIR-024 performance against targets
const target = z.object({
  kpiKey: z.string().max(40),
  label: text(120),
  year: z.number().int(),
  targetValue: z.number(),
  direction: z.enum(["higher", "lower"]),
  unit: z.enum(["count", "percent"]),
  amberBand: z.number().int(),
  sourceKey: z.string().max(40),
  ownerId: z.string(),
});
ep(r, "get", "/performance/metrics", OVERSEE, null, () => perf.metrics());
ep(r, "get", "/performance", OVERSEE, null, ({ actor, q }) =>
  perf.scorecard(actor, Number(q("year") ?? new Date().getUTCFullYear())),
);
ep(r, "post", "/performance/targets", EXEC, target, ({ actor, body }) =>
  perf.setTarget(actor, body),
);
ep(
  r,
  "post",
  "/performance/targets/:id/retire",
  EXEC,
  null,
  ({ actor, id }) => perf.deactivate(actor, id),
  200,
);
ep(
  r,
  "post",
  "/performance/targets/:id/record",
  STAFF,
  z.object({ actual: z.number(), note: text(300) }),
  ({ actor, id, body }) => perf.recordManual(actor, id, body.actual, body.note),
  200,
);
ep(
  r,
  "post",
  "/performance/refresh",
  EXEC,
  z.object({ year: z.number().int() }),
  ({ actor, body }) => perf.refreshLive(actor, body.year),
  200,
);

// BRD-020 board access history
ep(r, "get", "/board-access/packs", EXEC, null, ({ actor }) => access.packChoices(actor));
ep(r, "get", "/board-access/packs/:id", EXEC, null, ({ actor, id }) => access.summary(actor, id));
