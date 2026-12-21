// B4 quality desk: QMS-018 root-cause analysis.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b4-qa-rca-service.js";

export const registryB4QaRouter = Router();
const r = registryB4QaRouter;
const READ = [...S.RCA_READ],
  WRITE = [
    "QA_OFFICER",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
    "TRAINER",
    "FINANCE_OFFICER",
    "HR_OFFICER",
    "REGISTRAR",
    "ICT_ADMIN",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "SUPER_ADMIN",
  ],
  REVIEW = [...S.RCA_REVIEW];
const body = z.object({
  problem: z.string().max(3000),
  method: z.string(),
  whys: z.array(z.object({ question: z.string().max(400), answer: z.string().max(1000) })).max(8),
  causes: z
    .array(
      z.object({
        category: z.string(),
        cause: z.string().max(600),
        evidence: z.string().max(600),
        isRoot: z.boolean(),
      }),
    )
    .max(30),
  rootCause: z.string().max(1500),
  rootCategory: z.string().nullable(),
  verification: z.string().max(1500),
  recurrenceRisk: z.string(),
});
ep(r, "get", "/root-cause/actions", READ, null, ({ actor }) => S.actions(actor));
ep(r, "get", "/root-cause/patterns", READ, null, ({ actor }) => S.patterns(actor));
ep(r, "get", "/root-cause/action/:id", READ, null, ({ actor, id }) => S.forAction(actor, id));
ep(
  r,
  "post",
  "/root-cause/action/:id/save",
  WRITE,
  body,
  ({ actor, id, body }) => S.save(actor, id, body as S.SaveBody),
  200,
);
ep(
  r,
  "post",
  "/root-cause/:id/submit",
  WRITE,
  z.object({}),
  ({ actor, id }) => S.submit(actor, id),
  200,
);
ep(
  r,
  "post",
  "/root-cause/:id/review",
  REVIEW,
  z.object({ accept: z.boolean(), note: z.string().max(2000) }),
  ({ actor, id, body }) => S.review(actor, id, body.accept, body.note),
  200,
);
