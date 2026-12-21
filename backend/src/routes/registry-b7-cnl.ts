// B7 counselling routes (RESTRICTED-COUNSELLING): support plans (CNL-006), case closure (CNL-008), statistics (CNL-009), wellbeing report pack (CNL-010).
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as P from "../lib/b7-spl-service.js";
import * as C from "../lib/b7-ccl-service.js";
import * as S from "../lib/b7-cst-service.js";
import * as L from "../lib/b7-cld-service.js";

export const registryB7CnlRouter = Router();
const r = registryB7CnlRouter;
const empty = z.object({});
const COUNSEL = ["COUNSELLOR"];
const goal = z.object({
  goal: z.string().max(400),
  measure: z.string().max(400),
  targetDate: z.string(),
});
const adj = z.object({
  area: z.string(),
  arrangement: z.string().max(500),
  shareWith: z.array(z.string()).max(4),
});

// ---- CNL-006 support plans
ep(r, "get", "/support-plans", COUNSEL, null, ({ actor }) => P.board(actor));
ep(r, "get", "/support-plans/students", COUNSEL, null, ({ actor, q }) =>
  P.students(actor, q("q") ?? ""),
);
ep(
  r,
  "post",
  "/support-plans",
  COUNSEL,
  z.object({
    studentId: z.string(),
    startsOn: z.coerce.date(),
    reviewOn: z.coerce.date(),
    goals: z.array(goal).max(8),
    adjustments: z.array(adj).max(12),
  }),
  ({ actor, body }) => P.create(actor, body),
);
ep(
  r,
  "post",
  "/support-plans/:id/edit",
  COUNSEL,
  z.object({ adjustments: z.array(adj).max(12), goals: z.array(goal).max(8).optional() }),
  ({ actor, id, body }) => P.editAdjustments(actor, id, body.adjustments, body.goals),
  200,
);
ep(
  r,
  "post",
  "/support-plans/:id/offer",
  COUNSEL,
  empty,
  ({ actor, id }) => P.offer(actor, id),
  200,
);
ep(
  r,
  "post",
  "/support-plans/:id/review",
  COUNSEL,
  z.object({
    progress: z.record(z.string()),
    decision: z.string(),
    nextReviewOn: z.coerce.date().nullable(),
  }),
  ({ actor, id, body }) => P.review(actor, id, body),
  200,
);
ep(r, "get", "/support-plans/mine", ["STUDENT"], null, ({ actor }) => P.mine(actor));
ep(
  r,
  "post",
  "/support-plans/:id/agree",
  ["STUDENT"],
  z.object({ agreed: z.boolean(), roles: z.array(z.string()).max(4) }),
  ({ actor, id, body }) => P.agree(actor, id, body.roles, body.agreed),
  200,
);
ep(
  r,
  "get",
  "/support-plans/adjustments/:id",
  ["TRAINER", "DEPARTMENT_HEAD", "EXAMINATION_OFFICER", "ATTACHMENT_OFFICER"],
  null,
  ({ actor, id }) => P.adjustmentsFor(actor, id),
);

// ---- CNL-008 case closure
ep(r, "get", "/closures", COUNSEL, null, ({ actor }) => C.board(actor));
ep(r, "get", "/closures/follow-ups", COUNSEL, null, ({ actor }) => C.followUps(actor));
ep(
  r,
  "post",
  "/closures/cases/:id/attempts",
  COUNSEL,
  z.object({ attemptedAt: z.coerce.date(), channel: z.string(), reachedStudent: z.boolean() }),
  ({ actor, id, body }) => C.attempt(actor, id, body),
);
ep(
  r,
  "post",
  "/closures/cases/:id/close",
  COUNSEL,
  z.object({
    reason: z.string(),
    checklist: z.record(z.boolean()),
    followUpOn: z.coerce.date().nullable(),
  }),
  ({ actor, id, body }) => C.close(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/closures/:id/review",
  COUNSEL,
  z.object({ outcome: z.string(), note: z.string().max(800).default("") }),
  ({ actor, id, body }) => C.reviewClosure(actor, id, body),
  200,
);

// ---- CNL-009 statistics, CNL-010 report pack
ep(r, "get", "/statistics", [...S.STATS], null, ({ actor, q }) =>
  S.stats(actor, q("from"), q("to")),
);
ep(r, "get", "/reports", [...S.STATS], null, ({ actor }) => S.reports(actor));
ep(
  r,
  "get",
  "/reports/issued",
  [...S.STATS, "BOARD_MEMBER", "DEPARTMENT_HEAD"],
  null,
  ({ actor }) => S.mineIssued(actor),
);
ep(
  r,
  "post",
  "/reports",
  COUNSEL,
  z.object({ period: z.string(), narrative: z.string().max(3000) }),
  ({ actor, body }) => S.generate(actor, body.period, body.narrative),
);
ep(r, "post", "/reports/:id/approve", COUNSEL, empty, ({ actor, id }) => S.approve(actor, id), 200);
ep(
  r,
  "post",
  "/reports/:id/issue",
  COUNSEL,
  z.object({ recipients: z.array(z.string()).max(6) }),
  ({ actor, id, body }) => S.issue(actor, id, body.recipients),
  200,
);

// ---- CNL-006/008 caseload
ep(r, "get", "/caseload", COUNSEL, null, ({ actor }) => L.caseload(actor));
ep(r, "get", "/caseload/unassigned", COUNSEL, null, ({ actor }) => L.unassigned(actor));
ep(
  r,
  "post",
  "/caseload/cases/:id/claim",
  COUNSEL,
  empty,
  ({ actor, id }) => L.claim(actor, id),
  200,
);
