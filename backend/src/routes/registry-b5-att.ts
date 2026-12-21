// B5 attachment desk: ATT-011 workplace visit records, ATT-012 incident escalation.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b5-att-service.js";

export const registryB5AttRouter = Router();
const r = registryB5AttRouter;
const ALL = [...S.READERS];
const LOG = [...S.OFFICERS];
const RES = [...S.OFFICERS, ...S.SENIOR];
const checks = z.object({
  supervisorMet: z.boolean(),
  safetyOk: z.boolean(),
  tasksMatchPlan: z.boolean(),
  logbookReviewed: z.boolean(),
  studentInterviewed: z.boolean(),
});
ep(r, "get", "/attachment-desk/options", ALL, null, ({ actor }) => S.options(actor));
ep(r, "get", "/attachment-desk/schedule", ALL, null, ({ actor }) => S.schedule(actor));
ep(r, "get", "/attachment-desk/placements/:id/visits", ALL, null, ({ actor, id }) =>
  S.listVisits(actor, id),
);
ep(
  r,
  "post",
  "/attachment-desk/placements/:id/visits",
  LOG,
  z.object({
    visitedAt: z.coerce.date(),
    mode: z.string(),
    summary: z.string().max(4000),
    checks,
    followUpBy: z.coerce.date().nullish(),
  }),
  ({ actor, id, body }) =>
    S.recordVisit(actor, id, { ...body, followUpBy: body.followUpBy ?? null }),
);
ep(
  r,
  "post",
  "/attachment-desk/visits/:id/follow-up",
  LOG,
  z.object({ note: z.string().max(2000) }),
  ({ actor, id, body }) => S.completeFollowUp(actor, id, body.note),
  200,
);
ep(r, "get", "/attachment-desk/incidents", ALL, null, ({ actor, q }) =>
  S.listIncidents(actor, q("scope") ?? "all"),
);
ep(
  r,
  "post",
  "/attachment-desk/placements/:id/incidents",
  LOG,
  z.object({
    kind: z.string(),
    severity: z.string(),
    description: z.string().max(4000),
    occurredAt: z.coerce.date(),
  }),
  ({ actor, id, body }) => S.reportIncident(actor, id, body),
);
ep(
  r,
  "post",
  "/attachment-desk/incidents/:id/escalate",
  LOG,
  z.object({ toRole: z.string(), note: z.string().max(2000) }),
  ({ actor, id, body }) => S.escalate(actor, id, body.toRole, body.note),
  200,
);
ep(
  r,
  "post",
  "/attachment-desk/incidents/:id/resolve",
  RES,
  z.object({ resolution: z.string().max(4000) }),
  ({ actor, id, body }) => S.resolve(actor, id, body.resolution),
  200,
);
ep(
  r,
  "post",
  "/attachment-desk/incidents/:id/close",
  RES,
  z.object({}),
  ({ actor, id }) => S.close(actor, id),
  200,
);
