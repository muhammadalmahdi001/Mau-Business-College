// B5 regulatory inspector desk: RIN-010 inspection findings, RIN-011 official responses.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b5-rin-service.js";
import { DRAFTERS, SIGNERS } from "../lib/b5-rin-rules.js";

export const registryB5RinRouter = Router();
const r = registryB5RinRouter;
const ALL = [...S.READERS];
const INS = [...S.INSPECTORS, "SUPER_ADMIN"];
const action = z.object({
  action: z.string().max(500),
  owner: z.string().max(200),
  due: z.coerce.date(),
});
ep(r, "get", "/inspection-findings/options", ALL, null, ({ actor }) => S.options(actor));
ep(r, "get", "/inspection-findings", ALL, null, ({ actor, q }) =>
  S.list(actor, q("scope") ?? "all"),
);
ep(r, "get", "/inspection-findings/:id", ALL, null, ({ actor, id }) => S.detail(actor, id));
ep(
  r,
  "post",
  "/inspection-findings",
  INS,
  z.object({
    inspectionRef: z.string().max(100),
    area: z.string(),
    standardRef: z.string().max(200).nullish(),
    title: z.string().max(200),
    description: z.string().max(4000),
    severity: z.string(),
    responseDue: z.coerce.date().nullish(),
  }),
  ({ actor, body }) => S.issue(actor, { ...body, standardRef: body.standardRef ?? null }),
);
ep(
  r,
  "post",
  "/inspection-findings/:id/draft",
  DRAFTERS,
  z.object({ body: z.string().max(6000), actions: z.array(action).max(30) }),
  ({ actor, id, body }) => S.saveDraft(actor, id, body.body, body.actions),
  200,
);
ep(
  r,
  "post",
  "/inspection-findings/:id/submit",
  SIGNERS,
  z.object({}),
  ({ actor, id }) => S.submitResponse(actor, id),
  200,
);
ep(
  r,
  "post",
  "/inspection-findings/:id/judge",
  INS,
  z.object({ accept: z.boolean(), note: z.string().max(3000) }),
  ({ actor, id, body }) => S.judge(actor, id, body.accept, body.note),
  200,
);
ep(
  r,
  "post",
  "/inspection-findings/:id/close",
  INS,
  z.object({ note: z.string().max(2000) }),
  ({ actor, id, body }) => S.close(actor, id, body.note),
  200,
);
