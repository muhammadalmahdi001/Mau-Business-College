// B10 — data-protection governance desk routes (/api/registry-b10-dpr).
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as G from "../lib/b10-dpr-service.js";

export const registryB10DprRouter = Router();
const r = registryB10DprRouter;
ep(r, "get", "/catalogue", G.VIEW, null, () => G.catalogue());
ep(r, "get", "/assessments", G.VIEW, null, () => G.assessments());
ep(
  r,
  "post",
  "/assessments",
  G.GOV,
  z.object({ kind: z.string(), answers: z.record(z.boolean()), rationale: z.string() }),
  ({ actor, body }) => G.assess(actor, body.kind, body.answers, body.rationale),
);
ep(
  r,
  "post",
  "/assessments/:id/approve",
  G.GOV,
  null,
  ({ actor, id }) => G.approveAssessment(actor, id),
  200,
);
ep(r, "get", "/dpo", G.VIEW, null, () => G.appointments());
ep(
  r,
  "post",
  "/dpo",
  G.APPOINTERS,
  z.object({
    userId: z.string(),
    startDate: z.string(),
    note: z.string().default(""),
    regulatorNotifiedAt: z.string().optional(),
  }),
  ({ actor, body }) =>
    G.appoint(actor, body.userId, body.startDate, body.note, body.regulatorNotifiedAt),
);
ep(r, "get", "/requests", G.VIEW, null, () => G.requests());
ep(
  r,
  "post",
  "/requests/:id/verify",
  G.GOV,
  z.object({
    onBehalf: z.boolean(),
    actingName: z.string().optional(),
    relationship: z.string().optional(),
    authorityKind: z.string().optional(),
    authorityRef: z.string().optional(),
    outcome: z.string(),
    note: z.string().optional(),
  }),
  ({ actor, id, body }) => G.verifyRequester(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/requests/:id/draft",
  G.GOV,
  z.object({
    summary: z.string(),
    exemptionCode: z.string().optional(),
    exemptionNote: z.string().optional(),
  }),
  ({ actor, id, body }) => G.draft(actor, id, body.summary, body.exemptionCode, body.exemptionNote),
);
ep(
  r,
  "post",
  "/requests/:id/approve",
  G.GOV,
  z.object({ approve: z.boolean(), note: z.string().default("") }),
  ({ actor, id, body }) => G.approveResponse(actor, id, body.approve, body.note),
  200,
);
ep(r, "post", "/requests/:id/release", G.GOV, null, ({ actor, id }) => G.release(actor, id), 200);
ep(r, "post", "/requests/:id/reissue", G.GOV, null, ({ actor, id }) => G.reissue(actor, id), 200);
ep(r, "get", "/mine", [], null, ({ actor }) => G.mine(actor));
ep(
  r,
  "post",
  "/mine/:id/open",
  [],
  z.object({ code: z.string() }),
  ({ actor, id, body }) => G.deliver(actor, id, body.code),
  200,
);
ep(r, "get", "/incidents", G.VIEW, null, () => G.incidents());
ep(
  r,
  "post",
  "/incidents/:id/harm",
  G.GOV,
  z.object({
    likelihood: z.number(),
    severity: z.number(),
    subjects: z.number(),
    dataKinds: z.array(z.string()),
    mitigations: z.string(),
  }),
  ({ actor, id, body }) => G.harm(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/incidents/:id/review",
  G.GOV,
  z.object({
    rootCause: z.string(),
    whatWorked: z.string(),
    whatFailed: z.string(),
    actions: z.array(z.object({ text: z.string(), owner: z.string(), due: z.string() })),
  }),
  ({ actor, id, body }) => G.saveReview(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/incidents/:id/review/sign-off",
  G.GOV,
  null,
  ({ actor, id }) => G.signOffReview(actor, id),
  200,
);

// B11 DPR-032 backup-expiry coordination
ep(r, "get", "/backups", G.VIEW, null, () => G.backups());
ep(
  r,
  "post",
  "/backups",
  G.GOV,
  z.object({
    label: z.string(),
    location: z.string().default(""),
    takenAt: z.string(),
    retentionDays: z.number(),
  }),
  ({ actor, body }) => G.registerBackup(actor, body),
);
ep(
  r,
  "post",
  "/backups/:id/destroy",
  G.GOV,
  z.object({ note: z.string() }),
  ({ actor, id, body }) => G.destroyBackup(actor, id, body.note),
  200,
);
ep(r, "get", "/backups/:id/restore-check", G.VIEW, null, ({ id }) => G.restoreCheck(id));
ep(r, "get", "/backup-holds", G.VIEW, null, () => G.holds());
ep(
  r,
  "post",
  "/backup-holds",
  G.GOV,
  z.object({
    kind: z.string(),
    subjectRef: z.string(),
    requestId: z.string().optional(),
    erasedAt: z.string().optional(),
    note: z.string().optional(),
  }),
  ({ actor, body }) => G.flagHold(actor, body),
);
ep(r, "post", "/backup-holds/reconcile", G.GOV, null, ({ actor }) => G.reconcileHolds(actor), 200);
