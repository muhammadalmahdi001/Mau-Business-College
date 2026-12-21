// B7 quality assurance routes: QMS-007 delivery observations, QMS-013 results checks, QMS-020 policy review, QMS-029 audit closure, QMS-033 evidence register.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as T from "../lib/b7-tdr-service.js";
import * as Q from "../lib/b7-rqc-service.js";
import * as P from "../lib/b7-prc-service.js";
import * as A from "../lib/b7-acv-service.js";
import * as E from "../lib/b7-evr-service.js";

export const registryB7QaRouter = Router();
const r = registryB7QaRouter;
const empty = z.object({});
const file = z.object({ fileName: z.string().max(200), contentBase64: z.string().max(3_000_000) });

// ---- QMS-007 observations
ep(r, "get", "/observations", [...T.VIEWERS], null, ({ actor, q }) =>
  T.board(actor, { trainerId: q("trainerId"), status: q("status") }),
);
ep(r, "get", "/observations/trainers", [...T.OBSERVERS], null, ({ actor }) => T.trainers(actor));
const obs = z.object({
  trainerUserId: z.string(),
  courseId: z.string().nullish(),
  unitLabel: z.string().max(200),
  mode: z.string(),
  observedAt: z.coerce.date(),
  durationMin: z.number().int(),
  scores: z.record(z.number()),
  comments: z.record(z.string().max(600)).default({}),
  strengths: z.string().max(2000),
  improvements: z.string().max(2000),
});
ep(r, "post", "/observations", [...T.OBSERVERS], obs, ({ actor, body }) => T.save(actor, body));
ep(
  r,
  "post",
  "/observations/:id/save",
  [...T.OBSERVERS],
  obs,
  ({ actor, id, body }) => T.save(actor, body, id),
  200,
);
ep(
  r,
  "post",
  "/observations/:id/share",
  [...T.OBSERVERS],
  empty,
  ({ actor, id }) => T.share(actor, id),
  200,
);
ep(
  r,
  "post",
  "/observations/:id/respond",
  ["TRAINER"],
  z.object({ kind: z.enum(["acknowledge", "dispute"]), comment: z.string().max(1500).default("") }),
  ({ actor, id, body }) => T.respond(actor, id, body.kind, body.comment),
  200,
);
ep(
  r,
  "post",
  "/observations/:id/actions",
  [...T.OBSERVERS],
  z.object({ action: z.string().max(600), dueAt: z.coerce.date() }),
  ({ actor, id, body }) => T.addAction(actor, id, body),
);
ep(
  r,
  "post",
  "/observation-actions/:id/done",
  [...T.VIEWERS],
  z.object({ note: z.string().max(600) }),
  ({ actor, id, body }) => T.completeAction(actor, id, body.note),
  200,
);
ep(
  r,
  "post",
  "/observations/:id/close",
  [...T.OBSERVERS],
  empty,
  ({ actor, id }) => T.close(actor, id),
  200,
);
ep(r, "post", "/observations/chase", [...T.OBSERVERS], empty, ({ actor }) => T.chase(actor), 200);

// ---- QMS-013 results-quality checks
ep(r, "get", "/results-checks/assessments", [...Q.READ], null, ({ actor }) => Q.assessments(actor));
ep(r, "get", "/results-checks/summary", [...Q.READ], null, ({ actor }) => Q.summary(actor));
ep(r, "get", "/results-checks/assessments/:id/history", [...Q.READ], null, ({ actor, id }) =>
  Q.history(actor, id),
);
ep(r, "post", "/results-checks/assessments/:id/run", [...Q.WORK], empty, ({ actor, id }) =>
  Q.run(actor, id),
);
ep(
  r,
  "post",
  "/results-checks/flags/:id/resolve",
  [...Q.WORK],
  z.object({ status: z.enum(["explained", "escalated"]), text: z.string().max(1500) }),
  ({ actor, id, body }) => Q.resolve(actor, id, body.status, body.text),
  200,
);

// ---- QMS-020 policy review
ep(r, "get", "/policy-reviews", [...P.READ], null, ({ actor }) => P.board(actor));
ep(r, "get", "/policy-reviews/people", [...P.READ], null, ({ actor }) => P.people_(actor));
ep(r, "post", "/policy-reviews/sweep", [...P.WORK], empty, ({ actor }) => P.sweep(actor), 200);
ep(
  r,
  "post",
  "/policy-reviews/policies/:id/cycle",
  [...P.WORK],
  z.object({
    intervalMonths: z.number().int(),
    ownerId: z.string(),
    firstReviewAt: z.coerce.date().nullish(),
  }),
  ({ actor, id, body }) => P.setCycle(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/policy-reviews/policies/:id/open",
  [...P.WORK],
  z.object({ reviewerId: z.string(), dueAt: z.coerce.date() }),
  ({ actor, id, body }) => P.open(actor, id, body),
);
ep(
  r,
  "post",
  "/policy-reviews/:id/complete",
  [...P.READ],
  z.object({
    outcome: z.string(),
    summary: z.string().max(2000),
    consulted: z.array(z.string()).max(10),
    revisionPlan: z.string().max(2000).nullish(),
    revisionDue: z.coerce.date().nullish(),
  }),
  ({ actor, id, body }) => P.complete(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/policy-reviews/:id/decide",
  ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"],
  z.object({ decision: z.enum(["approve", "return"]), note: z.string().max(800).default("") }),
  ({ actor, id, body }) => P.approve(actor, id, body.decision, body.note),
  200,
);

// ---- QMS-029 audit closure
ep(r, "get", "/audit-closure", [...A.READ], null, ({ actor }) => A.board(actor));
ep(r, "get", "/audit-closure/findings/:id/verifiers", [...A.WORK], null, ({ actor, id }) =>
  A.candidates(actor, id),
);
ep(
  r,
  "post",
  "/audit-closure/findings/:id/request",
  [...A.WORK],
  z.object({ verifierId: z.string(), method: z.string() }),
  ({ actor, id, body }) => A.request(actor, id, body),
);
ep(
  r,
  "post",
  "/audit-closure/verifications/:id/complete",
  [...A.READ],
  z.object({
    verdict: z.string(),
    checked: z.string().max(1500),
    note: z.string().max(1500).default(""),
  }),
  ({ actor, id, body }) => A.complete(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/audit-closure/audits/:id/close",
  [...A.WORK],
  empty,
  ({ actor, id }) => A.closeAudit(actor, id),
  200,
);
ep(r, "post", "/audit-closure/chase", [...A.WORK], empty, ({ actor }) => A.chase(actor), 200);

// ---- QMS-033 evidence register
ep(r, "get", "/evidence", [...E.STAFF], null, ({ actor, q }) =>
  E.list(actor, { status: q("status"), standard: q("standard"), q: q("q") }),
);
ep(
  r,
  "post",
  "/evidence",
  [...E.SUBMIT],
  z
    .object({
      title: z.string().max(200),
      source: z.string(),
      sourceRef: z.string().max(500).nullish(),
      evidenceDate: z.coerce.date(),
      classification: z.string(),
      standardRefs: z.array(z.string()).max(12),
      retainUntil: z.coerce.date().nullish(),
      file: file.nullish(),
    })
    .transform((b) => ({
      ...b,
      sourceRef: b.sourceRef ?? null,
      retainUntil: b.retainUntil ?? null,
    })),
  ({ actor, body }) => E.create(actor, body),
);
ep(
  r,
  "post",
  "/evidence/:id/submit",
  [...E.SUBMIT],
  empty,
  ({ actor, id }) => E.move(actor, id, "submitted"),
  200,
);
ep(
  r,
  "post",
  "/evidence/:id/approve",
  [...E.APPROVE],
  empty,
  ({ actor, id }) => E.move(actor, id, "approved"),
  200,
);
ep(
  r,
  "post",
  "/evidence/:id/reject",
  [...E.APPROVE],
  z.object({ note: z.string().max(800) }),
  ({ actor, id, body }) => E.move(actor, id, "rejected", body.note),
  200,
);
ep(
  r,
  "post",
  "/evidence/:id/version",
  [...E.SUBMIT],
  z.object({
    note: z.string().max(600),
    sourceRef: z.string().max(500).nullish(),
    file: file.nullish(),
  }),
  ({ actor, id, body }) => E.newVersion(actor, id, body),
);
ep(r, "get", "/evidence/:id/versions", [...E.STAFF], null, ({ actor, id }) =>
  E.versions(actor, id),
);
ep(
  r,
  "post",
  "/evidence/:id/verify",
  [...E.STAFF],
  z.object({ file }).transform((b) => b.file),
  ({ actor, id, body }) => E.verify(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/evidence/:id/supersede",
  [...E.APPROVE],
  z.object({ note: z.string().max(600) }),
  ({ actor, id, body }) => E.supersede(actor, id, body.note),
  200,
);

// ---- QMS-027 equality monitoring
import * as Q27 from "../lib/b7-eqm-service.js";
import * as OCP from "../lib/b7-ocp-service.js";
ep(r, "get", "/equality/mine", ["STUDENT"], null, ({ actor }) => Q27.mine(actor));
ep(
  r,
  "post",
  "/equality/declare",
  ["STUDENT"],
  z.object({ gender: z.string(), disability: z.string(), consent: z.boolean() }),
  ({ actor, body }) => Q27.declare(actor, body),
  200,
);
ep(r, "post", "/equality/withdraw", ["STUDENT"], empty, ({ actor }) => Q27.withdraw(actor), 200);
ep(r, "get", "/equality/analysis", [...Q27.READ], null, ({ actor, q }) =>
  Q27.analysis(actor, q("programmeId")),
);
ep(r, "get", "/equality/people", [...Q27.READ], null, ({ actor }) => Q27.owners(actor));
ep(r, "get", "/equality/actions", [...Q27.READ], null, ({ actor }) => Q27.reviews(actor));
ep(
  r,
  "post",
  "/equality/actions",
  [...Q27.WORK],
  z.object({
    metric: z.string(),
    characteristic: z.string(),
    finding: z.string().max(1000),
    action: z.string().max(1000),
    ownerId: z.string(),
    dueAt: z.coerce.date(),
  }),
  ({ actor, body }) => Q27.addReview(actor, body),
);
ep(
  r,
  "post",
  "/equality/actions/:id/update",
  [...Q27.WORK],
  z.object({ status: z.enum(["actioned", "closed"]), note: z.string().max(800) }),
  ({ actor, id, body }) => Q27.closeReview(actor, id, body.status, body.note),
  200,
);

// ---- QMS-007 observation planner
ep(r, "get", "/observation-plan", [...OCP.READ], null, ({ actor, q }) =>
  OCP.plan(actor, q("state")),
);
ep(
  r,
  "post",
  "/observation-plan/nudge",
  [...OCP.WORK],
  z.object({}),
  ({ actor }) => OCP.nudge(actor),
  200,
);
