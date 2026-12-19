// B3 ADS-005 — configure eligibility rules per programme, record the facts read from documents, evaluate, and release a result to the applicant.
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";
import {
  audit,
  fail,
  logEvent,
  messageApplicant,
  myApplications,
  ownedApplication,
  staffApplication,
  staffNames,
  type Actor,
} from "./adm-common.js";
import {
  applicantWording,
  evaluateAll,
  factsProblem,
  OUTCOME_TEXT,
  ruleProblem,
  type Facts,
  type Outcome,
  type Reason,
  type Rule,
  type RuleKind,
} from "./adm-eligibility-rules.js";

type RuleRow = Awaited<ReturnType<typeof prisma.admEligibilityRule.findMany>>[number];
const asConfig = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const toRule = (r: RuleRow): Rule => ({
  id: r.id,
  kind: r.kind as RuleKind,
  label: r.label,
  config: asConfig(r.config),
  severity: r.severity === "refer" ? "refer" : "fail",
});
const grades = (v: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries(asConfig(v)).filter(([, g]) => typeof g === "string"),
  ) as Record<string, string>;

export async function rulesFor(programmeId: string) {
  const rows = await prisma.admEligibilityRule.findMany({
    where: { programmeId, active: true },
    orderBy: { createdAt: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    label: r.label,
    config: asConfig(r.config),
    severity: r.severity,
  }));
}

export async function addRule(
  actor: Actor,
  programmeId: string,
  i: { kind: string; label: string; severity: string; config: Record<string, unknown> },
) {
  const programme = await prisma.programme.findUnique({
    where: { id: programmeId },
    select: { id: true },
  });
  if (!programme) fail(404, "Programme not found.");
  const bad = ruleProblem(i.kind, i.severity, i.label, i.config);
  if (bad) fail(400, bad);
  const active = await prisma.admEligibilityRule.count({ where: { programmeId, active: true } });
  if (active >= 12)
    fail(409, "A programme can have at most 12 eligibility rules. Remove one first.");
  const row = await prisma.admEligibilityRule.create({
    data: {
      programmeId,
      kind: i.kind,
      label: i.label.trim(),
      severity: i.severity,
      config: i.config as Prisma.InputJsonValue,
      createdById: actor.id,
    },
  });
  await audit(actor, "ELIGIBILITY_RULE_ADDED", programmeId, { ruleId: row.id, kind: i.kind });
  return row;
}

export async function removeRule(actor: Actor, ruleId: string) {
  const r = await prisma.admEligibilityRule.findUnique({ where: { id: ruleId } });
  if (!r || !r.active) fail(404, "Rule not found.");
  await prisma.admEligibilityRule.update({ where: { id: ruleId }, data: { active: false } });
  await audit(actor, "ELIGIBILITY_RULE_REMOVED", r.programmeId, { ruleId });
  return { id: ruleId, removed: true };
}

export async function recordFacts(
  actor: Actor,
  applicationId: string,
  i: {
    dateOfBirth?: string | null;
    priorQualification?: string | null;
    priorQualificationLevel?: number | null;
    subjectGrades: Record<string, string>;
    note?: string;
  },
) {
  await staffApplication(applicationId);
  const clean = Object.fromEntries(
    Object.entries(i.subjectGrades)
      .filter(([s, g]) => s.trim() && g.trim())
      .map(([s, g]) => [s.trim().toUpperCase(), g.trim().toUpperCase()]),
  );
  const bad = factsProblem({ ...i, subjectGrades: clean });
  if (bad) fail(400, bad);
  const data = {
    dateOfBirth: i.dateOfBirth ? new Date(i.dateOfBirth) : null,
    priorQualification: i.priorQualification?.trim() || null,
    priorQualificationLevel: i.priorQualificationLevel ?? null,
    subjectGrades: clean as Prisma.InputJsonValue,
    note: i.note?.trim() || null,
    recordedById: actor.id,
  };
  const row = await prisma.admEligibilityFacts.upsert({
    where: { applicationId },
    update: data,
    create: { applicationId, ...data },
  });
  await audit(actor, "ELIGIBILITY_FACTS", applicationId, {});
  return row;
}

export async function factsOf(applicationId: string) {
  const app = await staffApplication(applicationId);
  const f = await prisma.admEligibilityFacts.findUnique({ where: { applicationId } });
  return {
    applicant: app.fullName,
    refNumber: app.refNumber,
    programme: app.programme.name,
    kcseGrade: app.kcseGrade,
    facts: f
      ? {
          dateOfBirth: f.dateOfBirth?.toISOString().slice(0, 10) ?? "",
          priorQualification: f.priorQualification ?? "",
          priorQualificationLevel: f.priorQualificationLevel,
          subjectGrades: grades(f.subjectGrades),
          note: f.note ?? "",
        }
      : null,
  };
}

export async function evaluate(actor: Actor, applicationId: string) {
  const app = await staffApplication(applicationId);
  const rules = (
    await prisma.admEligibilityRule.findMany({
      where: { programmeId: app.programmeId, active: true },
    })
  ).map(toRule);
  if (rules.length === 0) fail(409, "This programme has no eligibility rules yet. Add them first.");
  const f = await prisma.admEligibilityFacts.findUnique({ where: { applicationId } });
  const facts: Facts | null = f
    ? {
        dateOfBirth: f.dateOfBirth,
        priorQualificationLevel: f.priorQualificationLevel,
        subjectGrades: grades(f.subjectGrades),
      }
    : null;
  const { outcome, reasons } = evaluateAll(rules, {
    facts,
    appliedAt: app.createdAt,
    now: new Date(),
  });
  const row = await prisma.admEligibilityResult.create({
    data: {
      applicationId,
      outcome,
      reasons: reasons as unknown as Prisma.InputJsonValue,
      rulesChecked: rules.length,
      evaluatedById: actor.id,
    },
  });
  await audit(actor, "ELIGIBILITY_EVALUATED", applicationId, { outcome });
  return {
    id: row.id,
    outcome,
    outcomeText: OUTCOME_TEXT[outcome],
    reasons,
    rulesChecked: rules.length,
  };
}

export async function latestResult(applicationId: string) {
  const r = await prisma.admEligibilityResult.findFirst({
    where: { applicationId },
    orderBy: { createdAt: "desc" },
  });
  if (!r) return null;
  const names = await staffNames([r.evaluatedById, r.releasedById]);
  return {
    id: r.id,
    outcome: r.outcome as Outcome,
    outcomeText: OUTCOME_TEXT[r.outcome as Outcome],
    reasons: r.reasons as unknown as Reason[],
    rulesChecked: r.rulesChecked,
    evaluatedBy: names.get(r.evaluatedById) ?? "",
    at: r.createdAt.toISOString(),
    released: !!r.releasedAt,
    releasedBy: r.releasedById ? (names.get(r.releasedById) ?? "") : "",
    applicantNote: r.applicantNote,
  };
}

export async function release(actor: Actor, resultId: string, applicantNote: string) {
  const r = await prisma.admEligibilityResult.findUnique({ where: { id: resultId } });
  if (!r) fail(404, "Result not found.");
  if (r.releasedAt) fail(409, "This result was already released to the applicant.");
  const newer = await prisma.admEligibilityResult.count({
    where: { applicationId: r.applicationId, createdAt: { gt: r.createdAt } },
  });
  if (newer > 0) fail(409, "A newer evaluation exists. Release the latest one.");
  if (r.outcome === "refer" && applicantNote.trim().length < 10)
    fail(
      400,
      "A result that needs a person must carry a short note for the applicant (at least 10 characters).",
    );
  const app = await staffApplication(r.applicationId);
  await prisma.admEligibilityResult.update({
    where: { id: resultId },
    data: {
      releasedAt: new Date(),
      releasedById: actor.id,
      applicantNote: applicantNote.trim() || null,
    },
  });
  const wording = applicantWording(r.outcome as Outcome, applicantNote);
  await logEvent(app.id, "eligibility_released", "Entry requirements checked", {
    detail: wording,
    actor,
  });
  await messageApplicant(app, "status_updates", "Entry requirements checked", wording, {
    templateKey: "eligibility_released",
    sentById: actor.id,
  });
  await audit(actor, "ELIGIBILITY_RELEASED", app.id, { outcome: r.outcome });
  return { ok: true };
}

export async function myOutcome(userId: string, applicationId: string) {
  const app = await ownedApplication(userId, applicationId);
  const r = await prisma.admEligibilityResult.findFirst({
    where: { applicationId, releasedAt: { not: null } },
    orderBy: { createdAt: "desc" },
  });
  return {
    refNumber: app.refNumber,
    programme: app.programme.name,
    released: !!r,
    outcome: r?.outcome ?? null,
    wording: r ? applicantWording(r.outcome as Outcome, r.applicantNote) : null,
    at: r?.releasedAt?.toISOString() ?? null,
  };
}

export async function myOutcomes(userId: string) {
  const apps = await myApplications(userId);
  return Promise.all(
    apps.map((a) => myOutcome(userId, a.id).then((o) => ({ applicationId: a.id, ...o }))),
  );
}

/** Staff queue: open applications with the state of their latest check. */
export async function queue(programmeId?: string) {
  const apps = await prisma.application.findMany({
    where: {
      status: { in: ["SUBMITTED", "UNDER_REVIEW", "WAITLISTED"] },
      ...(programmeId ? { programmeId } : {}),
    },
    include: { programme: { select: { name: true } } },
    orderBy: { createdAt: "asc" },
    take: 300,
  });
  const results = await prisma.admEligibilityResult.findMany({
    where: { applicationId: { in: apps.map((a) => a.id) } },
    orderBy: { createdAt: "desc" },
  });
  const ruleCounts = await prisma.admEligibilityRule.groupBy({
    by: ["programmeId"],
    where: { active: true },
    _count: { _all: true },
  });
  return apps.map((a) => {
    const r = results.find((x) => x.applicationId === a.id);
    return {
      id: a.id,
      refNumber: a.refNumber,
      name: a.fullName,
      programme: a.programme.name,
      hasRules: ruleCounts.some((c) => c.programmeId === a.programmeId),
      outcome: r?.outcome ?? null,
      released: !!r?.releasedAt,
      appliedAt: a.createdAt.toISOString(),
    };
  });
}
