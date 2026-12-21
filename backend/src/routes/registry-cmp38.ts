// A38 CMP — mounted at /api/registry-cmp38. Competency and curriculum mapping, prerequisites, reassessment, curriculum documents, moderation and grading scales.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import * as po from "../lib/programme-outcome-service.js";
import * as lo from "../lib/lesson-outcome-map-service.js";
import * as ao from "../lib/activity-outcome-map-service.js";
import * as pre from "../lib/competency-prerequisite-service.js";
import * as re from "../lib/competency-reassessment-service.js";
import * as docs from "../lib/curriculum-document-service.js";
import * as mod from "../lib/competency-moderation-service.js";
import * as scale from "../lib/competency-scale-service.js";
export const registryCmp38Router = Router();
const R = registryCmp38Router,
  lvl = z.object({ key: z.string(), label: z.string(), minScore: z.number() });
ep(
  registryCmp38Router,
  "post",
  "/programmes/:id/outcomes",
  [],
  z.object({ code: z.string(), statement: z.string(), level: z.string() }),
  ({ actor, id, body }) => po.define(actor, id, body),
  200,
);
ep(
  registryCmp38Router,
  "post",
  "/programme-outcomes/:id/map",
  [],
  z.object({
    unitId: z.string(),
    weight: z.number().int().optional(),
    competencyId: z.string().optional(),
  }),
  ({ actor, id, body }) => po.map(actor, id, body.unitId, body.weight, body.competencyId),
  200,
);
ep(
  registryCmp38Router,
  "post",
  "/programme-outcomes/:id/unmap",
  [],
  z.object({ unitId: z.string() }),
  ({ actor, id, body }) => po.unmap(actor, id, body.unitId),
  200,
);
ep(registryCmp38Router, "get", "/programmes/:id/outcome-coverage", [], null, ({ actor, id }) =>
  po.coverage(actor, id),
);
ep(
  registryCmp38Router,
  "post",
  "/lessons/:id/outcomes",
  [],
  z.object({ learningOutcomeId: z.string(), coverage: z.string() }),
  ({ actor, id, body }) => lo.map(actor, id, body.learningOutcomeId, body.coverage),
  200,
);
ep(
  registryCmp38Router,
  "post",
  "/lessons/:id/outcomes/remove",
  [],
  z.object({ learningOutcomeId: z.string() }),
  ({ actor, id, body }) => lo.unmap(actor, id, body.learningOutcomeId),
  200,
);
ep(registryCmp38Router, "get", "/lessons/:id/outcomes", [], null, ({ actor, id }) =>
  lo.forLesson(actor, id),
);
ep(registryCmp38Router, "get", "/units/:id/outcome-gaps", [], null, ({ actor, id }) =>
  lo.unitGaps(actor, id),
);
ep(
  registryCmp38Router,
  "post",
  "/activity-outcomes",
  [],
  z.object({ activityType: z.string(), activityId: z.string(), learningOutcomeId: z.string() }),
  ({ actor, body }) => ao.map(actor, body.activityType, body.activityId, body.learningOutcomeId),
  200,
);
ep(
  registryCmp38Router,
  "post",
  "/activity-outcomes/remove",
  [],
  z.object({ activityType: z.string(), activityId: z.string(), learningOutcomeId: z.string() }),
  ({ actor, body }) => ao.unmap(actor, body.activityType, body.activityId, body.learningOutcomeId),
  200,
);
ep(registryCmp38Router, "get", "/outcomes/:id/activities", [], null, ({ id }) => ao.forOutcome(id));
ep(registryCmp38Router, "get", "/units/:id/unmapped-assessments", [], null, ({ actor, id }) =>
  ao.unmappedAssessments(actor, id),
);
ep(
  registryCmp38Router,
  "post",
  "/competencies/:id/prerequisites",
  [],
  z.object({ requiresId: z.string(), minLevel: z.string().optional() }),
  ({ actor, id, body }) => pre.add(actor, id, body.requiresId, body.minLevel),
  200,
);
ep(
  registryCmp38Router,
  "post",
  "/competencies/:id/prerequisites/remove",
  [],
  z.object({ requiresId: z.string() }),
  ({ actor, id, body }) => pre.remove(actor, id, body.requiresId),
  200,
);
ep(registryCmp38Router, "get", "/competencies/:id/prerequisites", [], null, ({ id }) =>
  pre.chain(id),
);
ep(registryCmp38Router, "get", "/programmes/:id/prerequisites", [], null, ({ id }) =>
  pre.forProgramme(id),
);
ep(registryCmp38Router, "get", "/competencies/:id/unmet", [], null, ({ id, q }) =>
  pre.unmet(q("studentId") ?? "", id),
);
ep(
  registryCmp38Router,
  "post",
  "/reassessments",
  [],
  z.object({ competencyId: z.string(), reason: z.string().max(500) }),
  ({ actor, body }) => re.request(actor.id, body.competencyId, body.reason),
);
ep(registryCmp38Router, "get", "/reassessments/mine", [], null, ({ actor }) => re.mine(actor.id));
ep(registryCmp38Router, "get", "/reassessments/queue", [], null, ({ actor }) => re.queue(actor));
ep(
  registryCmp38Router,
  "post",
  "/reassessments/:id/withdraw",
  [],
  null,
  ({ actor, id }) => re.withdraw(actor.id, id),
  200,
);
ep(
  registryCmp38Router,
  "post",
  "/reassessments/:id/decide",
  [],
  z.object({ approve: z.boolean(), scheduledFor: date.optional(), note: z.string().optional() }),
  ({ actor, id, body }) => re.decide(actor, id, body),
  200,
);
ep(
  registryCmp38Router,
  "post",
  "/reassessments/:id/complete",
  [],
  z.object({ level: z.string(), score: z.number().min(0).max(100).optional() }),
  ({ actor, id, body }) => re.complete(actor, id, body.level, body.score),
  200,
);
ep(
  registryCmp38Router,
  "post",
  "/documents",
  [],
  z.object({
    scopeType: z.string(),
    scopeId: z.string(),
    assetId: z.string(),
    title: z.string(),
    kind: z.string(),
  }),
  ({ actor, body }) => docs.attach(actor, body),
);
ep(registryCmp38Router, "get", "/documents", [], null, ({ q }) =>
  docs.forScope(q("scopeType") ?? "", q("scopeId") ?? ""),
);
ep(registryCmp38Router, "get", "/documents/mine", [], null, ({ actor }) =>
  docs.forLearner(actor.id),
);
ep(registryCmp38Router, "delete", "/documents/:id", [], null, ({ actor, id }) =>
  docs.remove(actor, id),
);
ep(
  registryCmp38Router,
  "post",
  "/moderation",
  [],
  z.object({ studentId: z.string(), competencyId: z.string(), proposedLevel: z.string() }),
  ({ actor, body }) => mod.submit(actor, body.studentId, body.competencyId, body.proposedLevel),
);
ep(registryCmp38Router, "get", "/moderation/queue", [], null, ({ actor }) => mod.queue(actor));
ep(registryCmp38Router, "get", "/moderation/mine", [], null, ({ actor }) => mod.mine(actor));
ep(
  registryCmp38Router,
  "post",
  "/moderation/:id/decide",
  [],
  z.object({ finalLevel: z.string(), note: z.string().default("") }),
  ({ actor, id, body }) => mod.decide(actor, id, body.finalLevel, body.note),
  200,
);
ep(registryCmp38Router, "get", "/competencies/:id/moderation-sample", [], null, ({ actor, id }) =>
  mod.sample(actor, id),
);
ep(registryCmp38Router, "get", "/scales", [], null, () => scale.list());
ep(registryCmp38Router, "get", "/scales/labels", [], null, () => scale.labels());
ep(
  registryCmp38Router,
  "post",
  "/scales",
  [],
  z.object({
    code: z.string(),
    name: z.string(),
    levels: z.array(lvl),
    isDefault: z.boolean().optional(),
    active: z.boolean().optional(),
  }),
  ({ actor, body }) => scale.save(actor, body),
  200,
);
ep(
  registryCmp38Router,
  "post",
  "/scales/preview",
  [],
  z.object({ levels: z.array(lvl) }),
  ({ body }) => scale.preview(body.levels),
  200,
);
ep(
  registryCmp38Router,
  "post",
  "/scales/resolve",
  [],
  z.object({ score: z.number(), scaleCode: z.string().optional() }),
  ({ body }) => scale.levelFor(body.score, body.scaleCode),
  200,
);
