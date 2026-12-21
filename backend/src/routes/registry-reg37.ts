// A37 REG — mounted at /api/registry-reg37. Thin wrappers over the compliance-register services.
import { Router } from "express";
import { z } from "zod/v3";
import { ep, date } from "./a33-route-kit.js";
import * as cit from "../lib/requirement-citation-service.js";
import * as ver from "../lib/requirement-version-service.js";
import * as app from "../lib/requirement-applicability-service.js";
import * as feat from "../lib/requirement-feature-mapping-service.js";
import * as course from "../lib/course-compliance-mapping-service.js";
import * as asm from "../lib/assessment-compliance-mapping-service.js";
import * as own from "../lib/requirement-owner-service.js";
import * as sch from "../lib/requirement-review-schedule-service.js";
import * as hist from "../lib/requirement-review-history-service.js";
import * as ret from "../lib/retention-policy-mapping-service.js";
import * as acc from "../lib/access-control-evidence-service.js";
import * as sec from "../lib/security-test-evidence-service.js";
import * as a11y from "../lib/accessibility-test-evidence-service.js";
import * as sign from "../lib/compliance-signoff-service.js";
export const registryReg37Router = Router();
const findings = z.object({
  critical: z.number().int().min(0),
  high: z.number().int().min(0),
  medium: z.number().int().min(0),
  low: z.number().int().min(0),
});
/* REG002 / REG003 / REG004 / REG005 */
ep(registryReg37Router, "get", "/requirements/:id/citations", [], null, ({ actor, id }) =>
  cit.listFor(actor, id),
);
ep(
  registryReg37Router,
  "post",
  "/requirements/:id/citations",
  [],
  z.object({
    kind: z.string(),
    reference: z.string(),
    document: z.string(),
    version: z.string(),
    quote: z.string().optional(),
    url: z.string().optional(),
  }),
  ({ actor, id, body }) => cit.add(actor, id, body),
);
ep(
  registryReg37Router,
  "post",
  "/citations/:id/verify",
  [],
  null,
  ({ actor, id }) => cit.verify(actor, id),
  200,
);
ep(registryReg37Router, "delete", "/citations/:id", [], null, ({ actor, id }) =>
  cit.remove(actor, id),
);
ep(registryReg37Router, "get", "/citations/gaps", [], null, ({ actor }) => cit.gaps(actor));
ep(registryReg37Router, "get", "/requirements/:id/versions", [], null, ({ actor, id }) =>
  ver.history(actor, id),
);
ep(
  registryReg37Router,
  "post",
  "/requirements/:id/versions",
  [],
  z.object({ note: z.string() }),
  ({ actor, id, body }) => ver.record(actor, id, body.note),
);
ep(registryReg37Router, "get", "/requirements/:id/versions/compare", [], null, ({ actor, id, q }) =>
  ver.compare(actor, id, Number(q("from")), Number(q("to"))),
);
ep(registryReg37Router, "get", "/requirements/:id/applicability", [], null, ({ actor, id }) =>
  app.get(actor, id),
);
ep(
  registryReg37Router,
  "post",
  "/requirements/:id/applicability",
  [],
  z.object({
    status: z.string(),
    reason: z.string().optional(),
    appliesTo: z.array(z.string()).optional(),
  }),
  ({ actor, id, body }) => app.decide(actor, id, body),
  200,
);
ep(registryReg37Router, "get", "/applicability", [], null, ({ actor }) => app.overview(actor));
ep(registryReg37Router, "get", "/requirements/:id/features", [], null, ({ actor, id }) =>
  feat.forRequirement(actor, id),
);
ep(
  registryReg37Router,
  "post",
  "/requirements/:id/features",
  [],
  z.object({ featureCode: z.string(), note: z.string().optional() }),
  ({ actor, id, body }) => feat.map(actor, id, body.featureCode, body.note),
);
ep(registryReg37Router, "delete", "/feature-mappings/:id", [], null, ({ actor, id }) =>
  feat.unmap(actor, id),
);
ep(registryReg37Router, "get", "/features/:id/requirements", [], null, ({ actor, id }) =>
  feat.forFeature(actor, id),
);
ep(registryReg37Router, "get", "/features/search", [], null, ({ actor, q }) =>
  Promise.resolve(feat.searchCatalogue(actor, q("q") ?? "")),
);
ep(registryReg37Router, "get", "/feature-coverage", [], null, ({ actor }) => feat.coverage(actor));
/* REG006 / REG007 */
ep(
  registryReg37Router,
  "post",
  "/courses/bulk-map",
  [],
  z.object({
    courseIds: z.array(z.string()),
    requirementIds: z.array(z.string()),
    note: z.string().optional(),
  }),
  ({ actor, body }) => course.bulkMap(actor, body.courseIds, body.requirementIds, body.note),
  200,
);
ep(registryReg37Router, "get", "/courses/:id/card", [], null, ({ actor, id }) =>
  course.card(actor, id),
);
ep(registryReg37Router, "get", "/course-coverage", [], null, ({ actor }) => course.coverage(actor));
ep(
  registryReg37Router,
  "post",
  "/assessments/:id/map",
  [],
  z.object({ requirementId: z.string(), note: z.string().optional() }),
  ({ actor, id, body }) => asm.map(actor, id, body.requirementId, body.note),
);
ep(
  registryReg37Router,
  "post",
  "/assessments/:id/unmap",
  [],
  z.object({ requirementId: z.string() }),
  ({ actor, id, body }) => asm.unmap(actor, id, body.requirementId),
  200,
);
ep(registryReg37Router, "get", "/assessments/:id/requirements", [], null, ({ actor, id }) =>
  asm.forAssessment(actor, id),
);
ep(registryReg37Router, "get", "/units/:id/assessment-coverage", [], null, ({ actor, id, q }) =>
  asm.unitCoverage(actor, id, Number(q("required") ?? 1)),
);
/* REG011 / REG012 / REG023 / REG030 */
ep(registryReg37Router, "get", "/requirements/:id/owners", [], null, ({ actor, id }) =>
  own.forRequirement(actor, id),
);
ep(
  registryReg37Router,
  "post",
  "/requirements/:id/owners",
  [],
  z.object({ userId: z.string(), kind: z.enum(["owner", "reviewer", "backup"]) }),
  ({ actor, id, body }) => own.assign(actor, id, body.userId, body.kind),
);
ep(
  registryReg37Router,
  "post",
  "/requirements/:id/owner/transfer",
  [],
  z.object({ userId: z.string() }),
  ({ actor, id, body }) => own.transferOwner(actor, id, body.userId),
  200,
);
ep(
  registryReg37Router,
  "post",
  "/owners/:id/release",
  [],
  null,
  ({ actor, id }) => own.release(actor, id),
  200,
);
ep(registryReg37Router, "get", "/my-requirements", [], null, ({ actor }) => own.mine(actor));
ep(registryReg37Router, "get", "/owner-gaps", [], null, ({ actor }) => own.gaps(actor));
ep(registryReg37Router, "get", "/review-schedule", [], null, ({ actor }) => sch.schedule(actor));
ep(
  registryReg37Router,
  "post",
  "/requirements/:id/next-review",
  [],
  z.object({ next: date }),
  ({ actor, id, body }) => sch.setNext(actor, id, body.next),
  200,
);
ep(registryReg37Router, "get", "/requirements/:id/suggest-review", [], null, ({ actor, id }) =>
  sch.suggest(actor, id),
);
ep(
  registryReg37Router,
  "post",
  "/review-reminders/send",
  ["SUPER_ADMIN", "QA_OFFICER", "PRINCIPAL"],
  null,
  () => sch.sendReminders(),
  200,
);
ep(registryReg37Router, "get", "/review-schedule.ics", [], null, async ({ actor, res }) => {
  const body = await sch.ics(actor);
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.status(200).send(body);
  return undefined;
});
ep(registryReg37Router, "get", "/requirements/:id/reviews", [], null, ({ actor, id }) =>
  hist.timeline(actor, id),
);
ep(
  registryReg37Router,
  "post",
  "/requirements/:id/reviews",
  [],
  z.object({
    outcome: z.enum(["confirmed", "updated", "issue_found"]),
    notes: z.string(),
    nextDue: date.optional(),
  }),
  ({ actor, id, body }) => hist.record(actor, id, body),
);
ep(registryReg37Router, "get", "/reviews/recent", [], null, ({ actor, q }) =>
  hist.recent(actor, Number(q("days") ?? 90)),
);
ep(registryReg37Router, "get", "/reviews/awaiting-sign-off", [], null, ({ actor }) =>
  sign.pending(actor),
);
ep(
  registryReg37Router,
  "post",
  "/reviews/:id/sign-off",
  [],
  z.object({ statement: z.string() }),
  ({ actor, id, body }) => sign.signOff(actor, id, body.statement),
  200,
);
ep(
  registryReg37Router,
  "post",
  "/reviews/:id/revoke-sign-off",
  [],
  z.object({ reason: z.string() }),
  ({ actor, id, body }) => sign.revoke(actor, id, body.reason),
  200,
);
ep(registryReg37Router, "get", "/requirements/:id/sign-offs", [], null, ({ actor, id }) =>
  sign.list(actor, id),
);
/* REG026 / REG027 / REG028 / REG029 */
ep(
  registryReg37Router,
  "post",
  "/requirements/:id/retention",
  [],
  z.object({
    recordClass: z.string(),
    minDays: z.number().int().optional(),
    maxDays: z.number().int().optional(),
    note: z.string().optional(),
  }),
  ({ actor, id, body }) => ret.link(actor, id, body),
  200,
);
ep(registryReg37Router, "delete", "/retention-links/:id", [], null, ({ actor, id }) =>
  ret.unlink(actor, id),
);
ep(registryReg37Router, "get", "/retention-check", [], null, ({ actor, q }) =>
  ret.check(actor, q("requirementId")),
);
ep(
  registryReg37Router,
  "post",
  "/evidence/access-control",
  [],
  z.object({ requirementId: z.string().optional() }),
  ({ actor, body }) => acc.generate(actor, body.requirementId),
  200,
);
ep(registryReg37Router, "get", "/evidence/access-control", [], null, ({ actor, q }) =>
  acc.list(actor, q("requirementId")),
);
ep(
  registryReg37Router,
  "post",
  "/evidence/:id/attest",
  [],
  null,
  ({ actor, id }) => acc.attest(actor, id),
  200,
);
ep(registryReg37Router, "get", "/evidence/security", [], null, ({ actor }) => sec.evidence(actor));
ep(registryReg37Router, "get", "/evidence/security/overdue", [], null, ({ actor }) =>
  sec.overdue(actor),
);
ep(
  registryReg37Router,
  "post",
  "/evidence/security",
  [],
  z.object({
    kind: z.string(),
    area: z.string(),
    performedBy: z.string(),
    performedAt: date,
    findings,
    passed: z.boolean(),
    reportRef: z.string(),
    requirementIds: z.array(z.string()).optional(),
  }),
  ({ actor, body }) => sec.record(actor, body),
);
ep(registryReg37Router, "get", "/evidence/accessibility", [], null, ({ actor }) =>
  a11y.evidence(actor),
);
ep(
  registryReg37Router,
  "post",
  "/evidence/accessibility",
  [],
  z.object({
    kind: z.string(),
    area: z.string(),
    standard: z.string(),
    performedBy: z.string(),
    performedAt: date,
    findings,
    passed: z.boolean(),
    reportRef: z.string(),
    requirementIds: z.array(z.string()).optional(),
  }),
  ({ actor, body }) => a11y.record(actor, body),
);
