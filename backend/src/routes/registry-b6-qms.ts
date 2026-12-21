// B6 quality and compliance routes: quality objectives (QMS-002), regulatory calendar (TVC-007), ODeL service incidents (TVC-029).
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as O from "../lib/b6-obj-service.js";
import * as D from "../lib/b6-dln-service.js";
import * as I from "../lib/b6-ode-service.js";

export const registryB6QmsRouter = Router();
const r = registryB6QmsRouter;
const READ = [...O.QMS_READ];
const WORK = [...O.QMS_WORK];
const num = z.number().finite();
ep(r, "get", "/objectives/owners", READ, null, ({ actor }) => O.owners(actor));
ep(r, "get", "/objectives", READ, null, ({ actor, q }) => O.board(actor, q("area") || undefined));
ep(
  r,
  "post",
  "/objectives",
  WORK,
  z.object({
    title: z.string().max(200),
    area: z.string(),
    statement: z.string().max(1500),
    measure: z.string().max(600),
    unit: z.string(),
    baseline: num.nullable(),
    target: num,
    direction: z.enum(["up", "down"]),
    reviewEvery: z.string(),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    ownerId: z.string(),
  }),
  ({ actor, body }) => O.create(actor, body),
);
ep(r, "post", "/objectives/remind", WORK, z.object({}), ({ actor }) => O.remindOverdue(actor), 200);
ep(
  r,
  "post",
  "/objectives/:id/approve",
  WORK,
  z.object({}),
  ({ actor, id }) => O.approve(actor, id),
  200,
);
ep(
  r,
  "post",
  "/objectives/:id/readings",
  READ,
  z.object({
    value: num,
    asAt: z.coerce.date(),
    source: z.string().max(300),
    note: z.string().max(500).nullish(),
  }),
  ({ actor, id, body }) => O.reading(actor, id, body),
);
ep(
  r,
  "post",
  "/objectives/:id/close",
  WORK,
  z.object({ outcome: z.enum(["achieved", "dropped"]), note: z.string().max(1500) }),
  ({ actor, id, body }) => O.close(actor, id, body.outcome, body.note),
  200,
);

ep(r, "get", "/deadlines", READ, null, ({ actor, q }) =>
  D.board(
    actor,
    q("year") ? Number(q("year")) : undefined,
    q("month") ? Number(q("month")) : undefined,
  ),
);
ep(
  r,
  "post",
  "/deadlines",
  WORK,
  z.object({
    body: z.string(),
    obligation: z.string().max(600),
    cadence: z.string(),
    dueAt: z.coerce.date(),
    ownerId: z.string(),
    leadDays: z.number().int().optional(),
  }),
  ({ actor, body }) => D.create(actor, body),
);
ep(r, "post", "/deadlines/warn", WORK, z.object({}), ({ actor }) => D.warn(actor), 200);
ep(
  r,
  "post",
  "/deadlines/:id/submit",
  READ,
  z.object({
    ref: z.string().max(200),
    evidence: z.string().max(500),
    submittedAt: z.coerce.date(),
    lateNote: z.string().max(500).optional(),
  }),
  ({ actor, id, body }) => D.submit(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/deadlines/:id/waive",
  WORK,
  z.object({ note: z.string().max(800) }),
  ({ actor, id, body }) => D.waive(actor, id, body.note),
  200,
);
ep(
  r,
  "post",
  "/deadlines/:id/reassign",
  WORK,
  z.object({ ownerId: z.string() }),
  ({ actor, id, body }) => D.reassign(actor, id, body.ownerId),
  200,
);

ep(r, "get", "/incidents", [...I.ODE_READ], null, ({ actor }) => I.board(actor));
ep(
  r,
  "post",
  "/incidents",
  [...I.ODE_WORK],
  z.object({
    service: z.string(),
    severity: z.string(),
    startedAt: z.coerce.date(),
    impact: z.string().max(1500),
    learnersAffected: z.number().int(),
    assessmentAffected: z.boolean(),
  }),
  ({ actor, body }) => I.open(actor, body),
);
ep(
  r,
  "post",
  "/incidents/:id/update",
  [...I.ODE_WORK],
  z.object({
    severity: z.string().optional(),
    learnersAffected: z.number().int().optional(),
    assessmentAffected: z.boolean().optional(),
    note: z.string().max(800),
  }),
  ({ actor, id, body }) => I.update(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/incidents/:id/mitigate",
  [...I.ODE_WORK],
  z.object({ note: z.string().max(1000) }),
  ({ actor, id, body }) => I.mitigate(actor, id, body.note),
  200,
);
ep(
  r,
  "post",
  "/incidents/:id/resolve",
  [...I.ODE_WORK],
  z.object({
    resolvedAt: z.coerce.date(),
    rootCause: z.string().max(2000).default(""),
    mitigation: z.string().max(1500).default(""),
    assessmentNote: z.string().max(1000).optional(),
  }),
  ({ actor, id, body }) => I.resolve(actor, id, body),
  200,
);
ep(r, "get", "/incidents/evidence", [...I.ODE_READ], null, async ({ actor, q, res }) => {
  const t = await I.evidence(actor, new Date(q("from") ?? ""), new Date(q("to") ?? ""));
  res.type("text/plain").send(t);
  return undefined as never;
});
