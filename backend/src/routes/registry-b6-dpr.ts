// B6 data-protection routes: lawful basis (DPR-004/007), DPIA (DPR-035/036/037), vendors (DPR-045/046/047), retention reviews and deletion evidence (DPR-030/031/032).
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { DPR_DECIDE, DPR_READ, DPR_WORK } from "../lib/b4-dpr-service.js";
import * as L from "../lib/b6-lbs-service.js";
import * as P from "../lib/b6-dpa-service.js";
import * as V from "../lib/b6-ven-service.js";
import * as W from "../lib/b6-rvw-service.js";

export const registryB6DprRouter = Router();
const r = registryB6DprRouter;
const READ = [...DPR_READ];
const WORK = [...DPR_WORK];
const DEC = [...DPR_DECIDE];
const note = z.object({ note: z.string().max(2000) });
// lawful basis
ep(r, "get", "/basis/options", READ, null, ({ actor }) => L.options(actor));
ep(r, "get", "/basis", READ, null, ({ actor, q }) => L.register(actor, q("status") || undefined));
ep(
  r,
  "post",
  "/basis",
  WORK,
  z.object({
    activity: z.string().max(200),
    purpose: z.string().max(600),
    basis: z.string(),
    basisNote: z.string().max(1500),
    dataCategories: z.array(z.string()).max(20),
    subjectGroups: z.array(z.string()).max(12),
  }),
  ({ actor, body }) => L.create(actor, body),
);
ep(
  r,
  "post",
  "/basis/:id/approve",
  DEC,
  z.object({}),
  ({ actor, id }) => L.decide(actor, id, true, ""),
  200,
);
ep(
  r,
  "post",
  "/basis/:id/refuse",
  DEC,
  note,
  ({ actor, id, body }) => L.decide(actor, id, false, body.note),
  200,
);
ep(
  r,
  "post",
  "/basis/:id/review",
  WORK,
  note,
  ({ actor, id, body }) => L.review(actor, id, body.note),
  200,
);
ep(
  r,
  "post",
  "/basis/:id/retire",
  DEC,
  z.object({ reason: z.string().max(1000) }),
  ({ actor, id, body }) => L.retire(actor, id, body.reason),
  200,
);
ep(
  r,
  "post",
  "/basis/check-purpose",
  READ,
  z.object({
    activity: z.string().max(200),
    purpose: z.string().max(600),
    categories: z.array(z.string()).max(20),
  }),
  ({ actor, body }) => L.checkPurpose(actor, body),
  200,
);
ep(r, "post", "/basis/remind", WORK, z.object({}), ({ actor }) => L.overdueReminders(actor), 200);
// DPIA
const factors = z.record(z.number());
ep(r, "get", "/dpia/options", READ, null, ({ actor }) => P.options(actor));
ep(r, "get", "/dpia", READ, null, ({ actor }) => P.list(actor));
ep(
  r,
  "post",
  "/dpia/screen",
  READ,
  z.object({ factors, activityId: z.string().nullish() }),
  ({ actor, body }) => P.screen(actor, body),
  200,
);
ep(
  r,
  "post",
  "/dpia",
  WORK,
  z.object({
    title: z.string().max(200),
    description: z.string().max(3000),
    activityId: z.string().nullish(),
    factors,
    mitigations: z
      .array(z.object({ text: z.string().max(300), reduces: z.number().int(), done: z.boolean() }))
      .max(15),
  }),
  ({ actor, body }) => P.create(actor, body),
);
ep(
  r,
  "post",
  "/dpia/:id/safeguards/:index/done",
  WORK,
  z.object({}),
  ({ actor, id, req }) => P.completeMitigation(actor, id, Number(req.params.index)),
  200,
);
ep(
  r,
  "post",
  "/dpia/:id/approve",
  DEC,
  note,
  ({ actor, id, body }) => P.decide(actor, id, true, body.note),
  200,
);
ep(
  r,
  "post",
  "/dpia/:id/refuse",
  DEC,
  note,
  ({ actor, id, body }) => P.decide(actor, id, false, body.note),
  200,
);
ep(
  r,
  "post",
  "/dpia/:id/change",
  WORK,
  z.object({ change: z.string(), note: z.string().max(1500) }),
  ({ actor, id, body }) => P.reportChange(actor, id, body.change, body.note),
  200,
);
ep(r, "post", "/dpia/sweep", WORK, z.object({}), ({ actor }) => P.sweepReviews(actor), 200);
// vendors
ep(r, "get", "/vendors/options", READ, null, ({ actor }) => V.options(actor));
ep(r, "get", "/vendors", READ, null, ({ actor }) => V.board(actor));
ep(
  r,
  "post",
  "/vendors",
  WORK,
  z.object({
    name: z.string().max(200),
    service: z.string().max(600),
    country: z.string().max(80),
    dataCategories: z.array(z.string()).max(20),
    factors,
  }),
  ({ actor, body }) => V.assess(actor, body),
);
ep(
  r,
  "post",
  "/vendors/:id/reassess",
  WORK,
  z.object({ factors, note: z.string().max(1000) }),
  ({ actor, id, body }) => V.reassess(actor, id, body.factors, body.note),
  200,
);
ep(
  r,
  "post",
  "/vendors/:id/agreements",
  WORK,
  z.object({
    kind: z.string(),
    signedAt: z.coerce.date(),
    expiresAt: z.coerce.date().nullish(),
    clauses: z.record(z.boolean()),
    breachNoticeHours: z.number().int().nullish(),
    ref: z.string().max(120).nullish(),
  }),
  ({ actor, id, body }) => V.recordAgreement(actor, id, body),
);
ep(
  r,
  "post",
  "/vendors/:id/status",
  DEC,
  z.object({ status: z.enum(["approved", "suspended", "exited"]), note: z.string().max(1000) }),
  ({ actor, id, body }) => V.setStatus(actor, id, body.status, body.note),
  200,
);
ep(
  r,
  "post",
  "/vendors/:id/subprocessors",
  WORK,
  z.object({
    name: z.string().max(200),
    service: z.string().max(300),
    country: z.string().max(80),
  }),
  ({ actor, id, body }) => V.proposeSubprocessor(actor, id, body),
);
ep(
  r,
  "post",
  "/subprocessors/:id/decide",
  DEC,
  z.object({ status: z.enum(["approved", "objected", "removed"]), note: z.string().max(1000) }),
  ({ actor, id, body }) => V.decideSubprocessor(actor, id, body.status, body.note),
  200,
);
// retention reviews and deletion evidence
ep(r, "get", "/reviews", READ, null, ({ actor }) => W.reviews(actor));
ep(r, "post", "/reviews/schedule", WORK, z.object({}), ({ actor }) => W.schedule(actor), 200);
ep(
  r,
  "post",
  "/reviews/mark-overdue",
  WORK,
  z.object({}),
  ({ actor }) => W.markOverdue(actor),
  200,
);
ep(
  r,
  "post",
  "/reviews/:id/complete",
  WORK,
  z.object({ outcome: z.string(), note: z.string().max(2000) }),
  ({ actor, id, body }) => W.completeReview(actor, id, body),
  200,
);
ep(r, "get", "/deletions", READ, null, ({ actor }) => W.evidence(actor));
ep(
  r,
  "post",
  "/deletions",
  WORK,
  z.object({
    recordClass: z.string(),
    itemCount: z.number().int(),
    method: z.string(),
    executedAt: z.coerce.date(),
    sourceRef: z.string().max(200).nullish(),
    backupDays: z.number().int().nullish(),
  }),
  ({ actor, body }) => W.recordDeletion(actor, body),
);
ep(
  r,
  "post",
  "/deletions/:id/verify",
  WORK,
  z.object({}),
  ({ actor, id }) => W.verify(actor, id),
  200,
);
ep(r, "get", "/deletions/:id/certificate", READ, null, async ({ actor, id, res }) => {
  const t = await W.certificate(actor, id);
  res.type("text/plain").send(t);
  return undefined as never;
});
