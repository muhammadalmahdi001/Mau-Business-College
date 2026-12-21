// B5 student portal: STD-017 scholarship applications.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b5-std-service.js";

export const registryB5StdRouter = Router();
const r = registryB5StdRouter;
const ALL = [...S.READERS, "STUDENT"];
const note = z.object({ note: z.string().max(2000) });
ep(r, "get", "/scholarships/options", ALL, null, ({ actor }) => S.options(actor));
ep(r, "get", "/scholarships/calls", ALL, null, ({ actor }) => S.listCalls(actor));
ep(
  r,
  "post",
  "/scholarships/calls",
  [...S.MANAGERS],
  z.object({
    title: z.string().max(200),
    sponsorName: z.string().max(200),
    kind: z.string(),
    amountKes: z.number().int(),
    places: z.number().int(),
    semester: z.string().max(100),
    criteria: z.string().max(4000),
    needBased: z.boolean(),
    eligibleProgrammeIds: z.array(z.string()).max(100),
    opensAt: z.coerce.date(),
    closesAt: z.coerce.date(),
  }),
  ({ actor, body }) => S.createCall(actor, body),
);
ep(
  r,
  "post",
  "/scholarships/calls/:id/close",
  [...S.MANAGERS],
  note,
  ({ actor, id, body }) => S.closeCall(actor, id, body.note),
  200,
);
ep(r, "get", "/scholarships/calls/:id/applications", [...S.READERS], null, ({ actor, id }) =>
  S.applicationsFor(actor, id),
);
ep(
  r,
  "post",
  "/scholarships/calls/:id/apply",
  ["STUDENT"],
  z.object({
    statement: z.string().max(4000),
    householdIncomeKes: z.number().int().nullable(),
    dependants: z.number().int(),
    referee: z.string().max(200).nullable(),
  }),
  ({ actor, id, body }) => S.apply(actor, id, body),
);
ep(r, "get", "/scholarships/mine", ["STUDENT"], null, ({ actor }) => S.myApplications(actor));
ep(
  r,
  "post",
  "/scholarships/applications/:id/withdraw",
  ["STUDENT"],
  note,
  ({ actor, id, body }) => S.withdraw(actor, id, body.note),
  200,
);
ep(
  r,
  "post",
  "/scholarships/applications/:id/decide",
  [...S.MANAGERS],
  z.object({
    outcome: z.enum(["shortlisted", "awarded", "declined"]),
    awardedKes: z.number().int().nullish(),
    note: z.string().max(2000),
  }),
  ({ actor, id, body }) => S.decide(actor, id, body.outcome, body.awardedKes, body.note),
  200,
);
