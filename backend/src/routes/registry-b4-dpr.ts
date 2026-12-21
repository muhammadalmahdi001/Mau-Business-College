// B4 data protection desk: DPR-033 retention exceptions, DPR-042 notification assessment, DPR-049 contract checks.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as S from "../lib/b4-dpr-service.js";

export const registryB4DprRouter = Router();
const r = registryB4DprRouter;
const READ = [...S.DPR_READ],
  WORK = [...S.DPR_WORK],
  DECIDE = [...S.DPR_DECIDE];
const note = z.object({ note: z.string().min(1).max(2000) });

// DPR-033
ep(r, "get", "/retention-exceptions/options", READ, null, ({ actor }) => S.recordClasses(actor));
ep(r, "get", "/retention-exceptions", READ, null, ({ actor, q }) =>
  S.listExceptions(actor, q("filter")),
);
ep(r, "get", "/retention-exceptions/:id", READ, null, ({ actor, id }) =>
  S.exceptionDetail(actor, id),
);
ep(
  r,
  "post",
  "/retention-exceptions",
  WORK,
  z.object({
    recordClass: z.string().min(1),
    scopeNote: z.string().max(1000),
    reason: z.string().max(2000),
    legalBasis: z.string(),
    reference: z.string().max(200).nullish(),
    proposedUntil: z.string(),
    reviewEveryDays: z.number().int(),
  }),
  ({ actor, body }) => S.requestException(actor, body),
);
ep(
  r,
  "post",
  "/retention-exceptions/sweep",
  WORK,
  z.object({}),
  ({ actor }) => S.sweepExpired(actor),
  200,
);
ep(
  r,
  "post",
  "/retention-exceptions/:id/decide",
  DECIDE,
  z.object({ approve: z.boolean(), note: z.string().max(2000) }),
  ({ actor, id, body }) => S.decideException(actor, id, body.approve, body.note),
  200,
);
ep(
  r,
  "post",
  "/retention-exceptions/:id/review",
  WORK,
  z.object({ note: z.string().max(2000), extendUntil: z.string().nullish() }),
  ({ actor, id, body }) => S.reviewException(actor, id, body.note, body.extendUntil),
  200,
);
ep(
  r,
  "post",
  "/retention-exceptions/:id/release",
  WORK,
  note,
  ({ actor, id, body }) => S.endException(actor, id, "released", body.note),
  200,
);
ep(
  r,
  "post",
  "/retention-exceptions/:id/revoke",
  DECIDE,
  note,
  ({ actor, id, body }) => S.endException(actor, id, "revoked", body.note),
  200,
);

// DPR-042
const factors = z.object({
  encrypted: z.boolean(),
  exfiltrated: z.boolean(),
  sensitive: z.boolean(),
  childrenInvolved: z.boolean(),
  publiclyExposed: z.boolean(),
  malicious: z.boolean(),
  mitigated: z.boolean(),
  recoverable: z.boolean(),
});
const na = z.object({
  title: z.string().max(200),
  summary: z.string().max(4000),
  incidentId: z.string().nullish(),
  discoveredAt: z.string(),
  containedAt: z.string().nullish(),
  dataCategories: z.array(z.string().max(40)).max(20),
  subjectGroups: z
    .array(
      z.object({
        group: z.string().min(1).max(80),
        count: z.number().int().min(0).max(10_000_000),
      }),
    )
    .max(20),
  factors,
});
ep(r, "get", "/notification-assessments/incidents", READ, null, ({ actor }) =>
  S.incidentChoices(actor),
);
ep(r, "get", "/notification-assessments", READ, null, ({ actor }) => S.listAssessments(actor));
ep(r, "get", "/notification-assessments/:id/odpc-draft", READ, null, ({ actor, id }) =>
  S.odpcDraft(actor, id),
);
ep(r, "get", "/notification-assessments/:id", READ, null, ({ actor, id }) =>
  S.assessmentDetail(actor, id),
);
ep(r, "post", "/notification-assessments", WORK, na, ({ actor, body }) =>
  S.createAssessment(actor, body as never),
);
ep(
  r,
  "post",
  "/notification-assessments/:id/reassess",
  WORK,
  na,
  ({ actor, id, body }) => S.reassess(actor, id, body as never),
  200,
);
ep(
  r,
  "post",
  "/notification-assessments/:id/decide",
  DECIDE,
  z.object({ decision: z.string(), rationale: z.string().max(2000) }),
  ({ actor, id, body }) => S.decideAssessment(actor, id, body.decision, body.rationale),
  200,
);
ep(
  r,
  "post",
  "/notification-assessments/:id/odpc",
  WORK,
  z.object({ reference: z.string().max(100), notifiedAt: z.string() }),
  ({ actor, id, body }) => S.recordOdpc(actor, id, body.reference, body.notifiedAt),
  200,
);
ep(
  r,
  "post",
  "/notification-assessments/:id/subjects-notified",
  WORK,
  z.object({ notice: z.string().max(8000) }),
  ({ actor, id, body }) => S.recordSubjectsNotified(actor, id, body.notice),
  200,
);
ep(
  r,
  "post",
  "/notification-assessments/:id/close",
  DECIDE,
  note,
  ({ actor, id, body }) => S.closeAssessment(actor, id, body.note),
  200,
);

// DPR-049
ep(r, "get", "/contract-checks", READ, null, ({ actor }) => S.contractBoard(actor));
ep(r, "get", "/contract-checks/:id/events", READ, null, ({ actor, id }) =>
  S.checkEvents(actor, id),
);
ep(
  r,
  "post",
  "/contract-checks",
  WORK,
  z.object({
    processorId: z.string().min(1),
    kind: z.enum(["renewal", "termination"]),
    dueOn: z.string().nullish(),
  }),
  ({ actor, body }) => S.openCheck(actor, body.processorId, body.kind, body.dueOn),
);
ep(
  r,
  "post",
  "/contract-checks/:id/item",
  WORK,
  z.object({
    key: z.string(),
    state: z.enum(["pass", "fail", "na", "pending"]),
    note: z.string().max(1000).optional(),
  }),
  ({ actor, id, body }) => S.markItem(actor, id, body.key, body.state, body.note),
  200,
);
ep(
  r,
  "post",
  "/contract-checks/:id/complete",
  WORK,
  z.object({
    outcome: z.string(),
    conditions: z.string().max(2000).nullish(),
    newExpiresOn: z.string().nullish(),
  }),
  ({ actor, id, body }) => S.completeCheck(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/contract-checks/:id/waive",
  DECIDE,
  z.object({ reason: z.string().max(2000) }),
  ({ actor, id, body }) => S.waiveCheck(actor, id, body.reason),
  200,
);
