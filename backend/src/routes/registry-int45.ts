// A45 INT — mounted at /api/registry-int45. INT001 INT002 INT003 INT004 INT005 INT008 INT011 INT014 INT015 INT017 INT019 INT020 INT021 INT023 INT029 INT030.
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { ALL_ROLES } from "../lib/a45-tst-rules.js";
import * as policy from "../lib/academic-integrity-policy-display-service.js";
import * as ack from "../lib/student-integrity-policy-acknowledgement-service.js";
import * as resources from "../lib/assessment-permitted-resources-service.js";
import * as aiUse from "../lib/assessment-ai-use-declarations-service.js";
import * as decl from "../lib/student-originality-declarations-service.js";
import * as cites from "../lib/citation-completeness-checks-service.js";
import * as evidence from "../lib/investigation-evidence-collection-service.js";
import * as responses from "../lib/student-response-records-service.js";
import * as review from "../lib/human-review-before-decision-service.js";
import * as conf from "../lib/case-confidentiality-service.js";
import * as repeat from "../lib/repeat-incident-reporting-service.js";
import * as remed from "../lib/educational-remediation-activities-service.js";
import * as authentic from "../lib/assessment-authenticity-measures-service.js";
import * as exposure from "../lib/question-exposure-controls-service.js";
import * as falsePos from "../lib/false-positive-review-service.js";
import * as reporting from "../lib/integrity-policy-reporting-service.js";

export const registryInt45Router = Router();
const R = registryInt45Router;
const STAFF = ["SUPER_ADMIN", "REGISTRAR", "EXAMINATION_OFFICER"] as const,
  VIEW = [
    "SUPER_ADMIN",
    "REGISTRAR",
    "EXAMINATION_OFFICER",
    "QA_OFFICER",
    "AUDITOR",
    "PRINCIPAL",
    "DEPUTY_PRINCIPAL",
    "REGULATORY_INSPECTOR",
  ] as const;
const TEACH = [
    "TRAINER",
    "SUPER_ADMIN",
    "EXAMINATION_OFFICER",
    "REGISTRAR",
    "QA_OFFICER",
    "DEPARTMENT_HEAD",
    "PROGRAMME_COORDINATOR",
  ] as const,
  LEARN = ["STUDENT"] as const,
  ANY = ALL_ROLES;
const CASEROLES = [
  "SUPER_ADMIN",
  "REGISTRAR",
  "EXAMINATION_OFFICER",
  "QA_OFFICER",
  "TRAINER",
  "STUDENT",
  "DEPARTMENT_HEAD",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "REGULATORY_INSPECTOR",
  "AUDITOR",
] as const;
const num = (v: string | undefined) => (v ? Number(v) : undefined);
const dt = z
  .string()
  .datetime()
  .transform((s) => new Date(s));
const resDecl = z.object({
  openBook: z.boolean(),
  resources: z.array(z.string().max(30)).max(12),
  collaboration: z.string().max(20),
  notes: z.string().max(500).nullable().optional(),
});
const aiDeclS = z.object({
  level: z.string().max(12),
  allowedUses: z.array(z.string().max(30)).max(8),
  disclosureRequired: z.boolean(),
  notes: z.string().max(500).nullable().optional(),
});

/* INT001 policy display */
ep(R, "get", "/policies", ANY, null, () => policy.list());
ep(R, "get", "/policies/:id", ANY, null, ({ actor, id }) => policy.open(actor, id));
ep(R, "get", "/policies-viewed/mine", ANY, null, ({ actor }) => policy.myViews(actor));
ep(R, "get", "/policies/:id/coverage", VIEW, null, ({ actor, id }) => policy.coverage(actor, id));
ep(R, "get", "/policies-viewed/recent", VIEW, null, ({ actor, q }) =>
  policy.recentViews(actor, num(q("limit"))),
);
/* INT002 acknowledgement */
ep(
  R,
  "post",
  "/policies/:id/acknowledge",
  ANY,
  z.object({ statement: z.string().max(200) }),
  ({ actor, id, body }) => ack.acknowledge(actor, id, body.statement),
  201,
);
ep(R, "get", "/policy-acknowledgements/pending", ANY, null, ({ actor }) => ack.pending(actor));
ep(R, "get", "/policy-acknowledgements/mine", ANY, null, ({ actor }) => ack.mine(actor));
ep(R, "get", "/policies/:id/not-acknowledged", VIEW, null, ({ actor, id, q }) =>
  ack.missing(actor, id, num(q("limit"))),
);
/* INT003 permitted resources */
ep(
  R,
  "put",
  "/assessments/:id/permitted-resources",
  TEACH,
  resDecl,
  ({ actor, id, body }) => resources.set(actor, id, body),
  200,
);
ep(R, "get", "/assessments/:id/permitted-resources", ANY, null, ({ actor, id }) =>
  resources.view(actor, id),
);
ep(R, "get", "/courses/:id/permitted-resources/coverage", TEACH, null, ({ actor, id }) =>
  resources.courseCoverage(actor, id),
);
/* INT004 AI-use declarations */
ep(
  R,
  "put",
  "/assessments/:id/ai-declaration",
  TEACH,
  aiDeclS,
  ({ actor, id, body }) => aiUse.set(actor, id, body),
  200,
);
ep(R, "get", "/assessments/:id/ai-declaration", ANY, null, ({ actor, id }) =>
  aiUse.view(actor, id),
);
ep(R, "get", "/ai-declaration/options", ANY, null, async () => aiUse.options());
ep(R, "get", "/courses/:id/ai-declaration/coverage", TEACH, null, ({ actor, id }) =>
  aiUse.courseCoverage(actor, id),
);
/* INT005 originality declarations */
ep(
  R,
  "post",
  "/assessments/:id/declarations",
  ANY,
  z.object({
    kind: z.string().max(20),
    payload: z.record(z.unknown()),
    statement: z.string().max(500).optional(),
  }),
  ({ actor, id, body }) => decl.declare(actor, id, body),
  201,
);
ep(R, "get", "/assessments/:id/declarations/status", ANY, null, ({ actor, id }) =>
  decl.status(actor, id),
);
ep(R, "get", "/assessments/:id/declarations/mine", ANY, null, ({ actor, id }) =>
  decl.mine(actor, id),
);
ep(R, "get", "/assessments/:id/declarations", TEACH, null, ({ actor, id }) =>
  decl.forAssessment(actor, id),
);
/* INT008 citation completeness */
ep(
  R,
  "post",
  "/submissions/:id/citation-check",
  ANY,
  null,
  ({ actor, id }) => cites.check(actor, id),
  201,
);
ep(R, "get", "/submissions/:id/citation-checks", ANY, null, ({ actor, id }) =>
  cites.history(actor, id),
);
ep(
  R,
  "post",
  "/citation-check/text",
  ANY,
  z.object({ text: z.string().max(200_000) }),
  async ({ body }) => cites.checkText(body.text),
  200,
);
/* INT011 evidence */
ep(
  R,
  "post",
  "/cases/:id/evidence",
  CASEROLES,
  z.object({
    kind: z.string().max(30),
    title: z.string().max(200),
    description: z.string().max(4000),
    sourceRef: z.string().max(500).nullable().optional(),
    authorisationRef: z.string().max(200),
  }),
  ({ actor, id, body }) => evidence.add(actor, id, body),
  201,
);
ep(R, "get", "/cases/:id/evidence", CASEROLES, null, ({ actor, id }) => evidence.list(actor, id));
ep(R, "get", "/cases/:id/evidence/verify", CASEROLES, null, ({ actor, id }) =>
  evidence.verify(actor, id),
);
ep(R, "get", "/evidence/audit", STAFF, null, ({ actor }) => evidence.auditAll(actor));
/* INT014 responses */
ep(
  R,
  "post",
  "/cases/:id/response-request",
  CASEROLES,
  z.object({ body: z.string().max(3000), dueAt: dt }),
  ({ actor, id, body }) => responses.request(actor, id, body),
  201,
);
ep(
  R,
  "post",
  "/cases/:id/explanation",
  LEARN,
  z.object({ body: z.string().max(8000) }),
  ({ actor, id, body }) => responses.explain(actor, id, body.body),
  201,
);
ep(R, "get", "/cases/:id/responses", CASEROLES, null, ({ actor, id }) =>
  responses.thread(actor, id),
);
/* INT015 human review */
ep(
  R,
  "post",
  "/cases/:id/human-review",
  STAFF,
  z.object({
    finding: z.string().max(30),
    recommendation: z.string().max(20),
    note: z.string().max(4000),
    evidenceReviewed: z.boolean(),
    responseReviewed: z.boolean(),
  }),
  ({ actor, id, body }) => review.record(actor, id, body),
  201,
);
ep(R, "get", "/cases/:id/human-reviews", CASEROLES, null, ({ actor, id }) =>
  review.list(actor, id),
);
ep(R, "get", "/cases/:id/decision-readiness", CASEROLES, null, ({ actor, id }) =>
  review.readiness(actor, id),
);
/* INT017 confidentiality */
ep(R, "get", "/confidential-cases", CASEROLES, null, ({ actor, q }) =>
  conf.visible(actor, q("mine") === "1"),
);
ep(R, "get", "/confidential-cases/:id", CASEROLES, null, ({ actor, id }) => conf.view(actor, id));
ep(
  R,
  "post",
  "/cases/:id/access",
  CASEROLES,
  z.object({ userId: z.string().max(40), reason: z.string().max(500) }),
  ({ actor, id, body }) => conf.grant(actor, id, body.userId, body.reason),
  201,
);
ep(
  R,
  "post",
  "/cases/:id/access/revoke",
  CASEROLES,
  z.object({ userId: z.string().max(40) }),
  ({ actor, id, body }) => conf.revoke(actor, id, body.userId),
  200,
);
ep(R, "get", "/cases/:id/access", CASEROLES, null, ({ actor, id }) => conf.grants(actor, id));
ep(R, "get", "/cases/:id/access-log", VIEW, null, ({ actor, id, q }) =>
  conf.accessLog(actor, id, num(q("limit"))),
);
ep(R, "get", "/case-access-log", VIEW, null, ({ actor, q }) =>
  conf.accessLog(actor, null, num(q("limit"))),
);
ep(R, "get", "/case-access-refusals", STAFF, null, ({ actor, q }) =>
  conf.refusals(actor, num(q("days"))),
);
/* INT019 repeat incidents */
ep(R, "get", "/repeat-incidents", VIEW, null, ({ actor }) => repeat.open(actor));
ep(
  R,
  "post",
  "/repeat-incidents/:id/acknowledge",
  STAFF,
  null,
  ({ actor, id }) => repeat.acknowledge(actor, id),
  200,
);
ep(R, "get", "/students/:id/repeat-incidents", STAFF, null, ({ actor, id }) =>
  repeat.forStudent(actor, id),
);
ep(R, "get", "/repeat-incidents/summary", VIEW, null, ({ actor }) => repeat.summary(actor));
/* INT020 remediation */
ep(
  R,
  "post",
  "/cases/:id/remediation",
  CASEROLES,
  z.object({ kind: z.string().max(30), title: z.string().max(200), dueAt: dt }),
  ({ actor, id, body }) => remed.assign(actor, id, body),
  201,
);
ep(R, "get", "/cases/:id/remediation", CASEROLES, null, ({ actor, id }) =>
  remed.forCase(actor, id),
);
ep(R, "get", "/remediation/mine", ANY, null, ({ actor }) => remed.mine(actor));
ep(
  R,
  "post",
  "/remediation/:id/submit",
  LEARN,
  z.object({ evidence: z.string().max(4000) }),
  ({ actor, id, body }) => remed.submit(actor, id, body.evidence),
  200,
);
ep(
  R,
  "post",
  "/remediation/:id/decide",
  STAFF,
  z.object({
    to: z.enum(["verified", "assigned", "waived"]),
    note: z.string().max(1000).optional(),
  }),
  ({ actor, id, body }) => remed.decide(actor, id, body.to, body.note),
  200,
);
ep(R, "get", "/remediation/overdue", VIEW, null, ({ actor }) => remed.overdue(actor));
/* INT021 authenticity measures */
ep(
  R,
  "put",
  "/assessments/:id/authenticity-measures",
  TEACH,
  z.object({ measures: z.array(z.string().max(30)).max(8) }),
  ({ actor, id, body }) => authentic.set(actor, id, body.measures),
  200,
);
ep(R, "get", "/assessments/:id/authenticity-measures", TEACH, null, ({ actor, id }) =>
  authentic.get(actor, id),
);
ep(R, "get", "/courses/:id/authenticity-measures", TEACH, null, ({ actor, id }) =>
  authentic.courseReport(actor, id),
);
/* INT023 question exposure */
ep(
  R,
  "put",
  "/questions/:id/exposure-policy",
  TEACH,
  z.object({ maxExposures: z.number().int(), windowDays: z.number().int() }),
  ({ actor, id, body }) => exposure.setPolicy(actor, id, body),
  200,
);
ep(R, "get", "/questions/:id/exposure", TEACH, null, ({ id }) => exposure.statusOf(id));
ep(
  R,
  "post",
  "/questions/:id/retire",
  TEACH,
  z.object({ restore: z.boolean().optional() }),
  ({ actor, id, body }) => exposure.retire(actor, id, body.restore),
  200,
);
ep(R, "get", "/exposure/overexposed", TEACH, null, ({ actor, q }) =>
  exposure.overexposed(actor, num(q("limit"))),
);
/* INT029 false-positive review */
ep(
  R,
  "post",
  "/false-positives",
  CASEROLES,
  z.object({
    caseId: z.string().max(40).nullable().optional(),
    similarityCheckId: z.string().max(40).nullable().optional(),
    reason: z.string().max(2000),
  }),
  ({ actor, body }) => falsePos.report(actor, body),
  201,
);
ep(R, "get", "/false-positives", STAFF, null, ({ actor, q }) =>
  falsePos.queue(actor, q("status") || "pending"),
);
ep(R, "get", "/false-positives/mine", ANY, null, ({ actor }) => falsePos.mine(actor));
ep(
  R,
  "post",
  "/false-positives/:id/resolve",
  STAFF,
  z.object({ to: z.string().max(30), resolution: z.string().max(2000) }),
  ({ actor, id, body }) => falsePos.resolve(actor, id, body.to, body.resolution),
  200,
);
ep(R, "get", "/false-positive-rates", VIEW, null, ({ actor, q }) =>
  falsePos.rates(actor, num(q("days"))),
);
/* INT030 policy reporting */
ep(
  R,
  "post",
  "/integrity-reports/build",
  VIEW,
  z.object({ from: dt, to: dt }),
  ({ actor, body }) => reporting.build(actor, body.from, body.to),
  200,
);
ep(
  R,
  "post",
  "/integrity-reports",
  VIEW,
  z.object({ from: dt, to: dt }),
  ({ actor, body }) => reporting.save(actor, body.from, body.to),
  201,
);
ep(R, "get", "/integrity-reports", VIEW, null, ({ actor, q }) =>
  reporting.saved(actor, num(q("limit"))),
);
ep(
  R,
  "post",
  "/integrity-reports/compare",
  VIEW,
  z.object({ before: z.string().max(40), after: z.string().max(40) }),
  ({ actor, body }) => reporting.compare(actor, body.before, body.after),
  200,
);
