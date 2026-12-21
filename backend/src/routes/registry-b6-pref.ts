// B6 consent and preference engine: ALU-008 contact preferences (alumni and staff view), EMP-011 data-sharing notices and authorisation.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b6-pref-service.js";

export const registryB6PrefRouter = Router();
const r = registryB6PrefRouter;
const ANYONE = [
  "ALUMNUS",
  "EMPLOYER",
  "STUDENT",
  "CAREER_OFFICER",
  "ATTACHMENT_OFFICER",
  "REGISTRAR",
  "DEPUTY_PRINCIPAL",
  "PRINCIPAL",
  "QA_OFFICER",
  "SUPER_ADMIN",
];
const STAFF = [...S.STAFF_VIEW];
const prefBody = z.object({
  email: z.boolean(),
  sms: z.boolean(),
  inApp: z.boolean(),
  topics: z.record(z.boolean()),
  frequency: z.string(),
  pausedUntil: z.coerce.date().nullish(),
});
ep(r, "get", "/contact-preferences/mine", ANYONE, null, ({ actor }) => S.myPrefs(actor));
ep(
  r,
  "put",
  "/contact-preferences/mine",
  ANYONE,
  prefBody,
  ({ actor, body }) => S.savePrefs(actor, { ...body, pausedUntil: body.pausedUntil ?? null }),
  200,
);
ep(r, "get", "/contact-preferences/coverage", STAFF, null, ({ actor }) => S.prefCoverage(actor));
const cat = z.object({ id: z.string(), label: z.string(), why: z.string() });
ep(r, "get", "/sharing/options", STAFF, null, ({ actor }) => S.noticeOptions(actor));
ep(r, "get", "/sharing/notices", STAFF, null, ({ actor }) => S.listNotices(actor));
ep(
  r,
  "post",
  "/sharing/notices",
  [...S.DRAFTERS],
  z.object({
    title: z.string().max(200),
    body: z.string().max(8000),
    categories: z.array(cat).max(12),
  }),
  ({ actor, body }) => S.draftNotice(actor, body),
);
ep(
  r,
  "post",
  "/sharing/notices/:id/publish",
  [...S.APPROVERS],
  z.object({}),
  ({ actor, id }) => S.publishNotice(actor, id),
  200,
);
ep(
  r,
  "post",
  "/sharing/notices/:id/discard",
  [...S.DRAFTERS],
  z.object({}),
  ({ actor, id }) => S.discardNotice(actor, id),
  200,
);
ep(r, "get", "/sharing/pending-acknowledgements", STAFF, null, ({ actor }) => S.pendingAcks(actor));
ep(r, "get", "/sharing/placements", STAFF, null, ({ actor }) => S.placementsForSharing(actor));
ep(
  r,
  "post",
  "/sharing/placements/:id/authorise",
  [...S.AUTHORISERS],
  z.object({ categories: z.array(z.string()).max(12), expiresAt: z.coerce.date() }),
  ({ actor, id, body }) => S.authorise(actor, id, body),
);
ep(
  r,
  "post",
  "/sharing/authorisations/:id/revoke",
  [...S.AUTHORISERS, ...S.APPROVERS],
  z.object({ reason: z.string().max(1000) }),
  ({ actor, id, body }) => S.revoke(actor, id, body.reason),
  200,
);
ep(r, "get", "/employer/notice", ["EMPLOYER"], null, ({ actor }) => S.employerNotice(actor));
ep(
  r,
  "post",
  "/employer/notice/:id/accept",
  ["EMPLOYER"],
  z.object({}),
  ({ actor, id }) => S.acceptNotice(actor, id),
  200,
);
ep(r, "get", "/employer/sharing", ["EMPLOYER"], null, ({ actor }) => S.employerSharing(actor));
