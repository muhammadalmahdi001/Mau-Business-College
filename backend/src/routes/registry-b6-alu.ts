// B6 alumni portal routes: ALU-001 profile, ALU-005 opportunities, ALU-009 correction requests, ALU-010 analytics.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b6-alu-service.js";

export const registryB6AluRouter = Router();
const r = registryB6AluRouter;
const ALU = ["ALUMNUS"];
const STAFF = [...S.STAFF];
const CAREER = ["CAREER_OFFICER", "SUPER_ADMIN"];
const profile = z.object({
  displayName: z.string().max(100),
  graduationYear: z.number().int().nullable(),
  employmentStatus: z.string(),
  employerName: z.string().max(120).nullish(),
  jobTitle: z.string().max(120).nullish(),
  industry: z.string().max(120).nullish(),
  location: z.string().max(120).nullish(),
  phone: z.string().max(30).nullish(),
  bio: z.string().max(800).nullish(),
  directoryOptIn: z.boolean(),
  mentorOptIn: z.boolean(),
  firstJobAt: z.coerce.date().nullish(),
});
ep(r, "get", "/profile/mine", ALU, null, ({ actor }) => S.myProfile(actor));
ep(
  r,
  "put",
  "/profile/mine",
  ALU,
  profile,
  ({ actor, body }) =>
    S.saveProfile(actor, {
      ...body,
      employerName: body.employerName ?? null,
      jobTitle: body.jobTitle ?? null,
      industry: body.industry ?? null,
      location: body.location ?? null,
      phone: body.phone ?? null,
      bio: body.bio ?? null,
      firstJobAt: body.firstJobAt ?? null,
    }),
  200,
);
ep(
  r,
  "post",
  "/profile/mine/confirm-employment",
  ALU,
  z.object({}),
  ({ actor }) => S.confirmEmployment(actor),
  200,
);
ep(
  r,
  "get",
  "/directory",
  ["ALUMNUS", "STUDENT", "CAREER_OFFICER", "SUPER_ADMIN"],
  null,
  ({ actor, q }) =>
    S.directory(actor, {
      year: q("year") ? Number(q("year")) : undefined,
      industry: q("industry"),
      mentors: q("mentors") === "1",
    }),
);
ep(r, "get", "/opportunities/options", ["ALUMNUS", "EMPLOYER", ...CAREER], null, () =>
  S.opportunityOptions(),
);
ep(
  r,
  "get",
  "/opportunities/board",
  ["ALUMNUS", "CAREER_OFFICER", "SUPER_ADMIN", "REGISTRAR"],
  null,
  ({ actor }) => S.board(actor),
);
ep(
  r,
  "post",
  "/opportunities",
  ["EMPLOYER", ...CAREER],
  z.object({
    title: z.string().max(200),
    kind: z.string(),
    organisation: z.string().max(200).optional(),
    description: z.string().max(5000),
    location: z.string().max(120).nullish(),
    industry: z.string().max(120).nullish(),
    applyBy: z.coerce.date(),
    contactEmail: z.string().max(200).nullish(),
  }),
  ({ actor, body }) => S.postOpportunity(actor, body),
);
ep(r, "get", "/opportunities/review", CAREER, null, ({ actor }) => S.moderationQueue(actor));
ep(
  r,
  "post",
  "/opportunities/:id/approve",
  CAREER,
  z.object({}),
  ({ actor, id }) => S.reviewOpportunity(actor, id, true, ""),
  200,
);
ep(
  r,
  "post",
  "/opportunities/:id/reject",
  CAREER,
  z.object({ note: z.string().max(1000) }),
  ({ actor, id, body }) => S.reviewOpportunity(actor, id, false, body.note),
  200,
);
ep(
  r,
  "post",
  "/opportunities/:id/close",
  ["EMPLOYER", ...CAREER],
  z.object({}),
  ({ actor, id }) => S.closeOpportunity(actor, id),
  200,
);
ep(
  r,
  "post",
  "/opportunities/:id/interest",
  ALU,
  z.object({ note: z.string().max(500).nullish(), on: z.boolean() }),
  ({ actor, id, body }) => S.expressInterest(actor, id, body.note ?? null, body.on),
  200,
);
ep(r, "get", "/opportunities/:id/interested", CAREER, null, ({ actor, id }) =>
  S.interested(actor, id),
);
ep(r, "get", "/corrections/options", ALU, null, ({ actor }) => S.correctionOptions(actor));
ep(r, "get", "/corrections/mine", ALU, null, ({ actor }) => S.myCorrections(actor));
ep(
  r,
  "post",
  "/corrections",
  ALU,
  z.object({
    field: z.string(),
    requestedValue: z.string().max(700),
    reason: z.string().max(2000),
  }),
  ({ actor, body }) => S.submitCorrection(actor, body),
);
ep(r, "get", "/corrections/queue", STAFF, null, ({ actor }) => S.correctionQueue(actor));
ep(
  r,
  "post",
  "/corrections/:id/approve",
  STAFF,
  z.object({ note: z.string().max(1000).optional() }),
  ({ actor, id, body }) => S.decideCorrection(actor, id, true, body.note ?? ""),
  200,
);
ep(
  r,
  "post",
  "/corrections/:id/reject",
  STAFF,
  z.object({ note: z.string().max(1000) }),
  ({ actor, id, body }) => S.decideCorrection(actor, id, false, body.note),
  200,
);
ep(r, "get", "/analytics", [...S.ANALYTICS], null, ({ actor, q }) =>
  S.analytics(actor, {
    year: q("year") ? Number(q("year")) : undefined,
    programmeId: q("programmeId"),
  }),
);
ep(
  r,
  "get",
  "/analytics/access-log",
  ["PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER", "SUPER_ADMIN"],
  null,
  ({ actor }) => S.analyticsAccessLog(actor),
);
