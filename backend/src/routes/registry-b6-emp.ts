// B6 employer portal routes: EMP-006 feedback, EMP-008 completion, EMP-010 organisation users, EMP-012 assigned trainees.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b6-emp-service.js";

export const registryB6EmpRouter = Router();
const r = registryB6EmpRouter;
const EMP = ["EMPLOYER"];
const VIEW = [...S.DESK_VIEW];
const DESK = [...S.DESK];
ep(r, "get", "/team", EMP, null, ({ actor }) => S.team(actor));
ep(
  r,
  "post",
  "/team/members",
  EMP,
  z.object({ email: z.string().max(200), orgRole: z.string() }),
  ({ actor, body }) => S.addMember(actor, body),
);
ep(
  r,
  "post",
  "/team/members/:id/role",
  EMP,
  z.object({ orgRole: z.string() }),
  ({ actor, id, body }) => S.changeRole(actor, id, body.orgRole),
  200,
);
ep(
  r,
  "post",
  "/team/members/:id/remove",
  EMP,
  z.object({}),
  ({ actor, id }) => S.removeMember(actor, id),
  200,
);
ep(r, "get", "/team/assignments", EMP, null, ({ actor }) => S.assignments(actor));
ep(
  r,
  "post",
  "/team/assignments",
  EMP,
  z.object({ placementId: z.string(), userId: z.string() }),
  ({ actor, body }) => S.assign(actor, body.placementId, body.userId),
);
ep(
  r,
  "post",
  "/team/assignments/:id/end",
  EMP,
  z.object({}),
  ({ actor, id }) => S.unassign(actor, id),
  200,
);
ep(r, "get", "/trainees", EMP, null, ({ actor }) => S.trainees(actor));
ep(
  r,
  "post",
  "/trainees/:id/logbook/:week/sign-off",
  EMP,
  z.object({}),
  ({ actor, id, req }) => S.signOffLogbook(actor, id, Number(req.params.week)),
  200,
);
ep(r, "get", "/completion", EMP, null, ({ actor }) => S.completionList(actor));
ep(
  r,
  "post",
  "/completion/:id",
  EMP,
  z.object({
    hoursCompleted: z.number().int(),
    daysAbsent: z.number().int(),
    outcome: z.string(),
    comment: z.string().max(3000),
    competencies: z.array(z.object({ name: z.string().max(120), level: z.string() })).max(25),
  }),
  ({ actor, id, body }) => S.confirmCompletion(actor, id, body),
);
ep(r, "get", "/completion-review", VIEW, null, ({ actor }) => S.completionReviewQueue(actor));
ep(
  r,
  "post",
  "/completion-review/:id/accept",
  DESK,
  z.object({ note: z.string().max(1000).optional() }),
  ({ actor, id, body }) => S.reviewCompletion(actor, id, true, body.note ?? ""),
  200,
);
ep(
  r,
  "post",
  "/completion-review/:id/query",
  DESK,
  z.object({ note: z.string().max(1000) }),
  ({ actor, id, body }) => S.reviewCompletion(actor, id, false, body.note),
  200,
);
ep(r, "get", "/feedback/mine", EMP, null, ({ actor }) => S.feedbackMine(actor));
ep(
  r,
  "post",
  "/feedback/placements/:id",
  EMP,
  z.object({
    periodEnd: z.coerce.date(),
    ratings: z.record(z.number()),
    strengths: z.string().max(2000),
    improvements: z.string().max(2000),
  }),
  ({ actor, id, body }) => S.giveFeedback(actor, id, body),
);
ep(r, "get", "/feedback/staff", VIEW, null, ({ actor, q }) =>
  S.feedbackStaffList(actor, q("flagged") === "1"),
);
ep(
  r,
  "post",
  "/feedback/:id/acknowledge",
  DESK,
  z.object({}),
  ({ actor, id }) => S.acknowledgeFeedback(actor, id),
  200,
);
