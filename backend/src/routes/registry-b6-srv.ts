// B6 survey engine routes (CAR-005, CAR-010, ALU-004).
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b6-srv-service.js";

export const registryB6SrvRouter = Router();
const r = registryB6SrvRouter;
const READ = [...S.READERS];
const MANAGE = [...S.MANAGERS];
const RESP = [...S.RESPONDENTS];
const q = z.object({
  id: z.string(),
  type: z.string(),
  prompt: z.string().max(400),
  required: z.boolean(),
  options: z
    .array(z.object({ id: z.string(), label: z.string().max(200) }))
    .max(12)
    .optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  lowLabel: z.string().max(80).optional(),
  highLabel: z.string().max(80).optional(),
});
const draft = {
  title: z.string().max(200),
  intro: z.string().max(3000),
  anonymous: z.boolean(),
  cohortYears: z.array(z.number().int()).max(40),
  programmeIds: z.array(z.string()).max(100),
  questions: z.array(q).max(45),
  opensAt: z.coerce.date().nullish(),
  closesAt: z.coerce.date().nullish(),
};
ep(r, "get", "/surveys/options", READ, null, ({ actor }) => S.options(actor));
ep(r, "get", "/surveys", READ, null, ({ actor, q: g }) => S.list(actor, g("kind")));
ep(r, "post", "/surveys", MANAGE, z.object({ kind: z.string(), ...draft }), ({ actor, body }) =>
  S.create(actor, {
    ...body,
    questions: body.questions as never,
    opensAt: body.opensAt ?? null,
    closesAt: body.closesAt ?? null,
  }),
);
ep(
  r,
  "put",
  "/surveys/:id",
  MANAGE,
  z.object(draft).partial(),
  ({ actor, id, body }) => S.update(actor, id, { ...body, questions: body.questions as never }),
  200,
);
ep(r, "delete", "/surveys/:id", MANAGE, null, ({ actor, id }) => S.discard(actor, id), 200);
ep(r, "get", "/surveys/:id/reach", READ, null, ({ actor, id }) => S.reach(actor, id));
ep(
  r,
  "post",
  "/surveys/:id/publish",
  MANAGE,
  z.object({}),
  ({ actor, id }) => S.publish(actor, id),
  200,
);
ep(
  r,
  "post",
  "/surveys/:id/remind",
  MANAGE,
  z.object({}),
  ({ actor, id }) => S.remind(actor, id),
  200,
);
ep(
  r,
  "post",
  "/surveys/:id/close",
  MANAGE,
  z.object({}),
  ({ actor, id }) => S.close(actor, id),
  200,
);
ep(r, "get", "/surveys/:id/results", READ, null, ({ actor, id }) => S.results(actor, id));
ep(r, "get", "/surveys/:id/results.csv", READ, null, async ({ actor, id, res }) => {
  const f = await S.resultsCsv(actor, id);
  res.setHeader("content-type", "text/csv; charset=utf-8");
  res.setHeader("content-disposition", `attachment; filename="${f.filename}"`);
  res.send(f.csv);
});
ep(r, "get", "/my-surveys", RESP, null, ({ actor }) => S.mine(actor));
ep(r, "get", "/my-surveys/:id", RESP, null, ({ actor, id }) => S.form(actor, id));
ep(
  r,
  "post",
  "/my-surveys/:id/answer",
  RESP,
  z.object({ answers: z.record(z.unknown()) }),
  ({ actor, id, body }) => S.respond(actor, id, body.answers),
  200,
);
