// B6 attachment routes: agreements (ATT-005), logbook review (ATT-008), outcome reports (ATT-016).
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as A from "../lib/b6-agr-service.js";
import * as L from "../lib/b6-lgr-service.js";
import * as O from "../lib/b6-out-service.js";

export const registryB6AttRouter = Router();
const r = registryB6AttRouter;
const READ = [...A.ATT_READ];
const WORK = [...A.ATT_WORK];
const terms = z.object({
  duties: z.string().max(3000),
  hoursPerWeek: z.number().int(),
  stipendKes: z.number().int(),
  insuranceCover: z.boolean(),
  insuranceRef: z.string().max(80).nullish(),
  confidentiality: z.boolean(),
  supervisorName: z.string().max(120),
});
const sign = z.object({ typedName: z.string().max(200), read: z.boolean() });
ep(r, "get", "/agreements", READ, null, ({ actor }) => A.desk(actor));
ep(r, "get", "/agreements/mine", ["STUDENT", "EMPLOYER"], null, ({ actor }) => A.mine(actor));
ep(
  r,
  "post",
  "/agreements/:id/save",
  WORK,
  terms,
  ({ actor, id, body }) => A.save(actor, id, { ...body, insuranceRef: body.insuranceRef ?? null }),
  200,
);
ep(
  r,
  "post",
  "/agreements/:id/send",
  WORK,
  z.object({}),
  ({ actor, id }) => A.send(actor, id),
  200,
);
ep(
  r,
  "post",
  "/agreements/:id/withdraw",
  WORK,
  z.object({ reason: z.string().max(500) }),
  ({ actor, id, body }) => A.withdraw(actor, id, body.reason),
  200,
);
ep(
  r,
  "post",
  "/agreements/:id/sign-student",
  ["STUDENT"],
  sign,
  ({ actor, id, body }) => A.studentSign(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/agreements/:id/sign-employer",
  ["EMPLOYER"],
  sign,
  ({ actor, id, body }) => A.employerSign(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/agreements/:id/sign-college",
  [...A.ATT_SIGN_COLLEGE],
  z.object({}),
  ({ actor, id }) => A.collegeSign(actor, id),
  200,
);
ep(
  r,
  "post",
  "/agreements/:id/start-placement",
  WORK,
  z.object({}),
  ({ actor, id }) => A.activate(actor, id),
  200,
);
ep(r, "get", "/logbooks", READ, null, ({ actor, q }) => L.list(actor, q("state") || undefined));
ep(r, "post", "/logbooks/chase-all", WORK, z.object({}), ({ actor }) => L.chaseAll(actor), 200);
ep(
  r,
  "post",
  "/logbooks/:id/chase",
  WORK,
  z.object({}),
  ({ actor, id }) => L.chase(actor, id),
  200,
);
const range = (q: (k: string) => string | undefined) =>
  [q("from") ? new Date(q("from")!) : null, q("to") ? new Date(q("to")!) : null] as const;
ep(r, "get", "/outcomes", READ, null, ({ actor, q }) => {
  const [f, t] = range(q);
  return O.report(actor, f, t);
});
ep(r, "get", "/outcomes/csv", READ, null, async ({ actor, q, res }) => {
  const [f, t] = range(q);
  const c = await O.csv(actor, f, t);
  res.type("text/csv").attachment("placement-outcomes.csv").send(c);
  return undefined as never;
});
