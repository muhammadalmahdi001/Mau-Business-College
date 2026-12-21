// B4 department head desk: HOD-012 programme resource requests.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b4-hod-resource-service.js";

export const registryB4HodRouter = Router();
const r = registryB4HodRouter;
const ALL = [...S.HOD_ALL];
const note = z.object({ note: z.string().max(2000) });
ep(r, "get", "/resource-requests/options", ALL, null, ({ actor }) => S.options(actor));
ep(r, "get", "/resource-requests", ALL, null, ({ actor, q }) => S.list(actor, q("scope") ?? "all"));
ep(r, "get", "/resource-requests/:id", ALL, null, ({ actor, id }) => S.detail(actor, id));
ep(
  r,
  "post",
  "/resource-requests",
  [...S.REQUESTERS],
  z.object({
    programmeId: z.string().min(1),
    kind: z.string(),
    title: z.string().max(200),
    justification: z.string().max(4000),
    items: z
      .array(z.object({ name: z.string().max(200), qty: z.number(), unitKes: z.number() }))
      .min(1)
      .max(50),
    priority: z.string(),
    studentsAffected: z.number(),
    neededBy: z.string(),
    submit: z.boolean(),
  }),
  ({ actor, body }) => S.create(actor, body as S.CreateBody),
);
ep(
  r,
  "post",
  "/resource-requests/:id/submit",
  [...S.REQUESTERS],
  z.object({}),
  ({ actor, id }) => S.submit(actor, id),
  200,
);
ep(
  r,
  "post",
  "/resource-requests/:id/withdraw",
  [...S.REQUESTERS],
  note,
  ({ actor, id, body }) => S.withdraw(actor, id, body.note),
  200,
);
ep(
  r,
  "post",
  "/resource-requests/:id/endorse",
  [...S.ENDORSERS],
  z.object({ endorse: z.boolean(), note: z.string().max(2000) }),
  ({ actor, id, body }) => S.endorse(actor, id, body.endorse, body.note),
  200,
);
ep(
  r,
  "post",
  "/resource-requests/:id/decide",
  [...S.DECIDERS],
  z.object({
    outcome: z.enum(["approved", "partly_approved", "rejected"]),
    approvedKes: z.number().int().nullish(),
    note: z.string().max(2000),
  }),
  ({ actor, id, body }) => S.decide(actor, id, body.outcome, body.approvedKes, body.note),
  200,
);
ep(
  r,
  "post",
  "/resource-requests/:id/fulfil",
  [...S.REQUESTERS, ...S.ENDORSERS],
  note,
  ({ actor, id, body }) => S.fulfil(actor, id, body.note),
  200,
);
