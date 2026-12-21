// A42 ANA — mounted at /api/registry-ana42. Completion prediction (train, score, validate), model monitoring with drift, and fairness review.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import * as predict from "../lib/completion-prediction-service.js";
import * as monitor from "../lib/model-monitoring-service.js";
import * as fairness from "../lib/fairness-review-service.js";
export const registryAna42Router = Router();
const SENIOR = [
  "SUPER_ADMIN",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "QA_OFFICER",
  "PROGRAMME_COORDINATOR",
  "REGISTRAR",
  "DEPARTMENT_HEAD",
];
ep(
  registryAna42Router,
  "post",
  "/model/train",
  SENIOR,
  null,
  ({ actor }) => predict.train(actor),
  200,
);
ep(registryAna42Router, "get", "/model/runs", SENIOR, null, ({ actor }) => predict.runs(actor));
ep(
  registryAna42Router,
  "get",
  "/scores",
  [...SENIOR, "TRAINER", "COUNSELLOR"],
  null,
  ({ actor, q }) =>
    predict.scoreActive(actor, {
      programmeId: q("programmeId"),
      limit: q("limit") ? Number(q("limit")) : undefined,
    }),
);
ep(
  registryAna42Router,
  "get",
  "/scores/student/:id",
  [...SENIOR, "TRAINER", "COUNSELLOR"],
  null,
  ({ actor, id }) => predict.forStudent(actor, id),
);
ep(registryAna42Router, "get", "/model/live-validation", SENIOR, null, ({ actor }) =>
  predict.validateLive(actor),
);
ep(registryAna42Router, "get", "/monitoring", SENIOR, null, ({ actor }) => monitor.check(actor));
ep(
  registryAna42Router,
  "post",
  "/fairness",
  SENIOR,
  z.object({ groupBy: z.string().max(20) }),
  ({ actor, body }) => fairness.review(actor, body.groupBy),
);
ep(registryAna42Router, "get", "/fairness", SENIOR, null, ({ actor }) => fairness.history(actor));
ep(
  registryAna42Router,
  "post",
  "/fairness/:id/decision",
  ["SUPER_ADMIN", "PRINCIPAL", "DEPUTY_PRINCIPAL", "QA_OFFICER"],
  z.object({ decision: z.string().max(20), note: z.string().max(600) }),
  ({ actor, id, body }) => fairness.decide(actor, id, body.decision, body.note),
  200,
);
