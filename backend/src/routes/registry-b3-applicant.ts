// B3 applicant journey routes — /api/registry-b3-applicant
//  Applicant (role APPLICANT): /me/...        Admissions staff: /staff/...
//  ADS-003/APP-003 checklists   /staff/checklists, /staff/checklists/:programmeId{,/history,/copy}, /staff/applications/:id/requirements, /me/applications/:id/requirements, /me/applications/:id/check-upload
//  ADS-005 eligibility          /staff/eligibility/..., /me/applications/:id/eligibility
//  ADS-013 duplicates           /staff/duplicates/...
//  ADS-014 statistics           /staff/statistics{,/csv}
//  ADS-015 capacity watch       /staff/capacity-watch/...
//  ADS-017 audit trail          /staff/audit-trail/...
//  ADS-011/APP-009/APP-008      /staff/comms/..., /me/applications/:id/correspondence
//  APP-010 data-protection      /me/notice{,/acknowledge}, /staff/notice/...
import { Router } from "express";
import { z } from "zod/v3";
import { ep } from "./a33-route-kit.js";
import { prisma } from "../lib/prisma.js";
import { ADM_OVERRIDE_ROLES, ADM_STAFF_ROLES } from "../lib/adm-common.js";
import {
  checkUpload,
  checklistFor,
  checklistHistory,
  copyChecklist,
  myRequirements,
  programmeChoices,
  saveChecklist,
  staffRequirements,
} from "../lib/adm-doc-checklist-service.js";
import {
  addRule,
  evaluate,
  factsOf,
  latestResult,
  myOutcomes,
  queue as eligibilityQueue,
  recordFacts,
  release,
  removeRule,
  rulesFor,
} from "../lib/adm-eligibility-service.js";
import {
  cases as duplicateCases,
  decide as decideDuplicate,
  possibleDuplicatesOf,
  scan as scanDuplicates,
  summary as duplicateSummary,
} from "../lib/adm-duplicate-service.js";
import { admissionStatistics, statisticsCsv } from "../lib/adm-statistics-service.js";
import {
  acknowledgeAlert,
  alertHistory,
  board as capacityBoard,
  clearThresholds,
  setThresholds,
  sweep,
  thresholds,
  waitlistSuggestions,
} from "../lib/adm-capacity-watch-service.js";
import { findApplications, trail, trailExport } from "../lib/adm-audit-trail-service.js";
import {
  campaignDeliveries,
  campaigns,
  messageOne,
  myCorrespondence,
  previewAudience,
  retireTemplate,
  retryDelivery,
  saveTemplate,
  sendCampaign,
  templates,
} from "../lib/adm-comms-service.js";
import {
  acknowledge,
  acknowledgementReport,
  currentForApplicant,
  noticeVersions,
  previewNotice,
  publishNotice,
} from "../lib/adm-dp-notice-service.js";
import { DOC_CATEGORIES } from "../lib/adm-doc-checklist-rules.js";
import { RULE_KINDS } from "../lib/adm-eligibility-rules.js";

export const registryB3ApplicantRouter = Router();
const r = registryB3ApplicantRouter;
const APPLICANT = ["APPLICANT"] as const;
const STAFF = ADM_STAFF_ROLES;
const DECIDERS = ADM_OVERRIDE_ROLES;
const OVERSIGHT = [...ADM_STAFF_ROLES, "QA_OFFICER", "AUDITOR"] as const;

// ---- ADS-003 / APP-003
const itemSchema = z.object({
  category: z.string().min(1).max(40),
  label: z.string().max(120),
  hint: z.string().max(300).default(""),
  mandatory: z.boolean(),
  appliesWhen: z.enum(["always", "prior_learning"]),
  acceptedFormats: z.array(z.string().max(6)).max(6),
  maxSizeMb: z.number().int().min(1).max(25),
  sortOrder: z.number().int().default(0),
});
ep(r, "get", "/staff/checklists/types", STAFF, null, () => DOC_CATEGORIES);
ep(r, "get", "/staff/checklists", STAFF, null, () => programmeChoices());
ep(r, "get", "/staff/checklists/:id", STAFF, null, ({ id }) => checklistFor(id));
ep(r, "get", "/staff/checklists/:id/history", STAFF, null, ({ id }) => checklistHistory(id));
ep(
  r,
  "post",
  "/staff/checklists/:id",
  DECIDERS,
  z.object({ items: z.array(itemSchema).min(1).max(15) }),
  ({ actor, id, body }) => saveChecklist(actor, id, body.items),
  200,
);
ep(
  r,
  "post",
  "/staff/checklists/:id/copy",
  DECIDERS,
  z.object({ fromProgrammeId: z.string().min(1) }),
  ({ actor, id, body }) => copyChecklist(actor, body.fromProgrammeId, id),
  200,
);
ep(r, "get", "/staff/applications/:id/requirements", STAFF, null, ({ id }) =>
  staffRequirements(id),
);
ep(r, "get", "/me/applications/:id/requirements", APPLICANT, null, ({ actor, id }) =>
  myRequirements(actor.id, id),
);
ep(
  r,
  "post",
  "/me/applications/:id/check-upload",
  APPLICANT,
  z.object({
    category: z.string().max(40),
    fileName: z.string().max(200),
    sizeBytes: z.number().int().min(0),
  }),
  async ({ actor, id, body }) => {
    const mine = await myRequirements(actor.id, id);
    if (!mine.rows.some((x) => x.category === body.category))
      return { ok: false, problem: "That document is not on your list." };
    const app = await prisma.application.findUnique({
      where: { id },
      select: { programmeId: true },
    });
    return checkUpload(app!.programmeId, body.category, body.fileName, body.sizeBytes);
  },
  200,
);

// ---- ADS-005
const ruleBody = z.object({
  kind: z.enum(RULE_KINDS.map((k) => k.id) as [string, ...string[]]),
  label: z.string().max(120),
  severity: z.enum(["fail", "refer"]),
  config: z.record(z.unknown()),
});
ep(r, "get", "/staff/eligibility/queue", STAFF, null, ({ q }) =>
  eligibilityQueue(q("programmeId")),
);
ep(r, "get", "/staff/eligibility/programmes/:id/rules", STAFF, null, ({ id }) => rulesFor(id));
ep(
  r,
  "post",
  "/staff/eligibility/programmes/:id/rules",
  DECIDERS,
  ruleBody,
  ({ actor, id, body }) => addRule(actor, id, body),
);
ep(
  r,
  "post",
  "/staff/eligibility/rules/:id/remove",
  DECIDERS,
  null,
  ({ actor, id }) => removeRule(actor, id),
  200,
);
ep(r, "get", "/staff/eligibility/applications/:id", STAFF, null, async ({ id }) => ({
  facts: await factsOf(id),
  result: await latestResult(id),
}));
ep(
  r,
  "post",
  "/staff/eligibility/applications/:id/facts",
  STAFF,
  z.object({
    dateOfBirth: z.string().nullable().optional(),
    priorQualification: z.string().max(200).nullable().optional(),
    priorQualificationLevel: z.number().int().min(1).max(10).nullable().optional(),
    subjectGrades: z.record(z.string().max(4)),
    note: z.string().max(500).optional(),
  }),
  ({ actor, id, body }) => recordFacts(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/staff/eligibility/applications/:id/evaluate",
  STAFF,
  null,
  ({ actor, id }) => evaluate(actor, id),
  200,
);
ep(
  r,
  "post",
  "/staff/eligibility/results/:id/release",
  DECIDERS,
  z.object({ applicantNote: z.string().max(500).default("") }),
  ({ actor, id, body }) => release(actor, id, body.applicantNote),
  200,
);
ep(r, "get", "/me/eligibility", APPLICANT, null, ({ actor }) => myOutcomes(actor.id));

// ---- ADS-013
ep(r, "get", "/staff/duplicates/summary", STAFF, null, () => duplicateSummary());
ep(r, "get", "/staff/duplicates", STAFF, null, ({ q }) => duplicateCases(q("status") ?? "open"));
ep(r, "get", "/staff/duplicates/of/:id", STAFF, null, ({ id }) => possibleDuplicatesOf(id));
ep(
  r,
  "post",
  "/staff/duplicates/scan",
  STAFF,
  z.object({ days: z.number().int().min(1).max(730).optional() }),
  ({ actor, body }) => scanDuplicates(actor, body.days ?? 180),
  200,
);
ep(
  r,
  "post",
  "/staff/duplicates/:id/decide",
  DECIDERS,
  z.object({ to: z.enum(["merged", "dismissed"]), note: z.string().max(500) }),
  ({ actor, id, body }) => decideDuplicate(actor, id, body.to, body.note),
  200,
);

// ---- ADS-014
ep(r, "get", "/staff/statistics", OVERSIGHT, null, ({ q }) =>
  admissionStatistics({ from: q("from"), to: q("to"), programmeId: q("programmeId") }),
);
ep(r, "get", "/staff/statistics/csv", OVERSIGHT, null, ({ q }) =>
  statisticsCsv({ from: q("from"), to: q("to"), programmeId: q("programmeId") }),
);

// ---- ADS-015
const thr = z.object({
  warnPct: z.number().int(),
  criticalPct: z.number().int(),
  declineBufferPct: z.number().int(),
});
ep(r, "get", "/staff/capacity-watch", STAFF, null, () => capacityBoard());
ep(r, "get", "/staff/capacity-watch/alerts", STAFF, null, ({ q }) =>
  alertHistory(Number(q("days") ?? 120)),
);
ep(r, "get", "/staff/capacity-watch/thresholds", STAFF, null, () => thresholds());
ep(r, "get", "/staff/capacity-watch/waitlist", STAFF, null, ({ q }) =>
  waitlistSuggestions(q("programmeId") ?? "", q("intakeKey") ?? ""),
);
ep(r, "post", "/staff/capacity-watch/sweep", STAFF, null, ({ actor }) => sweep(actor), 200);
ep(
  r,
  "post",
  "/staff/capacity-watch/alerts/:id/acknowledge",
  STAFF,
  null,
  ({ actor, id }) => acknowledgeAlert(actor, id),
  200,
);
ep(
  r,
  "post",
  "/staff/capacity-watch/thresholds/:id",
  DECIDERS,
  thr,
  ({ actor, id, body }) => setThresholds(actor, id, body),
  200,
);
ep(
  r,
  "post",
  "/staff/capacity-watch/thresholds/:id/clear",
  DECIDERS,
  null,
  ({ actor, id }) => clearThresholds(actor, id),
  200,
);

// ---- ADS-017
ep(r, "get", "/staff/audit-trail/find", OVERSIGHT, null, ({ q }) => findApplications(q("q") ?? ""));
ep(r, "get", "/staff/audit-trail/:id", OVERSIGHT, null, ({ actor, id, q }) =>
  trail(actor, id, {
    sources: q("sources")?.split(",").filter(Boolean),
    staffOnly: q("staffOnly") === "1",
    q: q("q"),
  }),
);
ep(r, "get", "/staff/audit-trail/:id/export", OVERSIGHT, null, ({ actor, id }) =>
  trailExport(actor, id),
);

// ---- ADS-011 / APP-009 / APP-008
const audience = z.object({
  programmeId: z.string().optional(),
  statuses: z.array(z.string().max(20)).max(6),
});
const draft = z.object({
  name: z.string().max(120),
  topic: z.string().max(20),
  subject: z.string().max(160),
  body: z.string().max(2000),
});
ep(r, "get", "/staff/comms/templates", STAFF, null, () => templates());
ep(
  r,
  "post",
  "/staff/comms/templates",
  STAFF,
  draft.extend({ id: z.string().optional() }),
  ({ actor, body }) => saveTemplate(actor, body),
);
ep(
  r,
  "post",
  "/staff/comms/templates/:id/retire",
  STAFF,
  null,
  ({ actor, id }) => retireTemplate(actor, id),
  200,
);
ep(
  r,
  "post",
  "/staff/comms/preview",
  STAFF,
  z.object({ audience, topic: z.string().max(20) }),
  ({ body }) => previewAudience(body.audience, body.topic),
  200,
);
ep(r, "post", "/staff/comms/send", STAFF, draft.extend({ audience }), ({ actor, body }) =>
  sendCampaign(actor, body),
);
ep(
  r,
  "post",
  "/staff/comms/applications/:id/send",
  STAFF,
  draft.omit({ name: true }),
  ({ actor, id, body }) => messageOne(actor, id, body),
);
ep(r, "get", "/staff/comms/campaigns", STAFF, null, () => campaigns());
ep(r, "get", "/staff/comms/campaigns/:id/deliveries", STAFF, null, ({ id, q }) =>
  campaignDeliveries(id, q("status")),
);
ep(
  r,
  "post",
  "/staff/comms/deliveries/:id/retry",
  STAFF,
  null,
  ({ actor, id }) => retryDelivery(actor, id),
  200,
);
ep(r, "get", "/me/applications/:id/correspondence", APPLICANT, null, ({ actor, id }) =>
  myCorrespondence(actor.id, id),
);

// ---- APP-010
const notice = z.object({
  title: z.string().max(160),
  summary: z.string().max(700),
  body: z.string().max(20000),
  changeNote: z.string().max(500).default(""),
});
ep(r, "get", "/me/notice", APPLICANT, null, ({ actor }) => currentForApplicant(actor.id));
ep(
  r,
  "post",
  "/me/notice/acknowledge",
  APPLICANT,
  z.object({ version: z.number().int().min(1), applicationId: z.string().optional() }),
  ({ actor, body }) => acknowledge(actor.id, body.version, body.applicationId),
  200,
);
ep(r, "get", "/staff/notice/versions", OVERSIGHT, null, () => noticeVersions());
ep(r, "get", "/staff/notice/report", OVERSIGHT, null, () => acknowledgementReport());
ep(r, "post", "/staff/notice/preview", DECIDERS, notice, ({ body }) => previewNotice(body), 200);
ep(r, "post", "/staff/notice/publish", DECIDERS, notice, ({ actor, body }) =>
  publishNotice(actor, body),
);
