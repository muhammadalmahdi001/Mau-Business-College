// B5 internal audit desk: AUD-011 financial-control testing.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b5-aud-service.js";

export const registryB5AudRouter = Router();
const r = registryB5AudRouter;
const ALL = [...S.READERS];
const WORK = [...S.TESTERS];
ep(r, "get", "/control-tests/options", ALL, null, ({ actor }) => S.options(actor));
ep(r, "get", "/control-tests/population", ALL, null, ({ actor, q }) =>
  S.populationFor(actor, q("area") ?? "", new Date(q("from") ?? ""), new Date(q("to") ?? "")),
);
ep(r, "get", "/control-tests", ALL, null, ({ actor }) => S.list(actor));
ep(r, "get", "/control-tests/:id", ALL, null, ({ actor, id }) => S.detail(actor, id));
ep(
  r,
  "post",
  "/control-tests",
  WORK,
  z.object({
    controlName: z.string().max(200),
    area: z.string(),
    objective: z.string().max(2000),
    procedure: z.string().max(4000),
    auditId: z.string().nullish(),
    population: z.number().int(),
    sampleSize: z.number().int(),
    tolerableExceptions: z.number().int(),
    periodFrom: z.coerce.date(),
    periodTo: z.coerce.date(),
  }),
  ({ actor, body }) => S.create(actor, body),
);
ep(
  r,
  "post",
  "/control-tests/:id/draw",
  WORK,
  z.object({ seed: z.number().int().min(1).max(2_000_000_000) }),
  ({ actor, id, body }) => S.drawSample(actor, id, body.seed),
  200,
);
ep(
  r,
  "post",
  "/control-tests/:id/samples",
  WORK,
  z.object({
    items: z
      .array(z.object({ reference: z.string().max(200), amountKes: z.number().int().nullish() }))
      .min(1)
      .max(500),
  }),
  ({ actor, id, body }) => S.addSamples(actor, id, body.items),
);
ep(
  r,
  "post",
  "/control-tests/:id/samples/:sampleId/result",
  WORK,
  z.object({ result: z.enum(["pass", "exception"]), note: z.string().max(2000) }),
  ({ actor, id, body, req }) =>
    S.recordResult(actor, id, String(req.params.sampleId), body.result, body.note),
  200,
);
ep(
  r,
  "post",
  "/control-tests/:id/conclude",
  WORK,
  z.object({ conclusion: z.string(), note: z.string().max(4000) }),
  ({ actor, id, body }) => S.conclude(actor, id, body.conclusion, body.note),
  200,
);
ep(
  r,
  "post",
  "/control-tests/:id/cancel",
  WORK,
  z.object({ note: z.string().max(2000) }),
  ({ actor, id, body }) => S.cancel(actor, id, body.note),
  200,
);
