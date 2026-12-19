import { buildOdpcNotice } from "./b4-dpr-odpc.js";
// B4 data protection services: DPR-033 retention exceptions, DPR-042 data-subject notification assessment, DPR-049 contract renewal/termination checks.
// Reads RetentionRule, SecurityIncident and ProcessorRecord; writes only its own Dpr* tables, plus ProcessorRecord expiry/status when a check completes.
import { prisma } from "./prisma.js";
import { audit, fail, notify, people, nameOf, type Actor } from "./gov-common.js";
import * as R from "./b4-dpr-rules.js";

export const DPR_READ = [
  "ICT_ADMIN",
  "QA_OFFICER",
  "REGISTRAR",
  "HR_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
  "AUDITOR",
] as const;
export const DPR_WORK = [
  "ICT_ADMIN",
  "QA_OFFICER",
  "REGISTRAR",
  "HR_OFFICER",
  "PRINCIPAL",
  "DEPUTY_PRINCIPAL",
  "SUPER_ADMIN",
] as const;
export const DPR_DECIDE = ["PRINCIPAL", "DEPUTY_PRINCIPAL", "SUPER_ADMIN"] as const;
const may = (list: readonly string[], a: Actor, msg: string) => {
  if (!list.includes(a.role)) fail(403, msg);
};
const mayRead = (a: Actor) =>
  may(
    DPR_READ,
    a,
    "The data protection desk is for the data protection team, the Principal and auditors.",
  );
const mayWork = (a: Actor) => may(DPR_WORK, a, "Auditors can read this desk but not change it.");
const mayDecide = (a: Actor) =>
  may(DPR_DECIDE, a, "Only the Principal or Deputy Principal can decide this.");
const date = (v: string | Date, what: string) => {
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) fail(400, `${what} is not a valid date.`);
  return d;
};
async function nextCode(
  prefix: string,
  model: "dprRetentionException" | "dprNotificationAssessment" | "dprContractCheck",
) {
  const year = new Date().getUTCFullYear();
  const n = await (prisma as any)[model].count({
    where: { code: { startsWith: `${prefix}-${year}-` } },
  });
  return R.codeFor(prefix, year, n + 1);
}
const deciderIds = async () =>
  (
    await prisma.user.findMany({
      where: { role: { in: [...DPR_DECIDE] as never[] }, isActive: true },
      select: { id: true },
    })
  ).map((u) => u.id);

// ===================== DPR-033 retention exceptions =====================
export async function recordClasses(actor: Actor) {
  mayRead(actor);
  const rules = await prisma.retentionRule.findMany({
    select: { recordClass: true, retainDays: true, action: true, enabled: true },
    orderBy: { recordClass: "asc" },
  });
  return {
    classes: rules.map((r) => ({
      recordClass: r.recordClass,
      retainDays: r.retainDays,
      action: r.action,
      enabled: r.enabled,
    })),
    legalBases: R.LEGAL_BASES,
    maxDays: R.MAX_EXCEPTION_DAYS,
  };
}
const shapeEx = (e: any, who: Map<string, any>, now: Date) => ({
  id: e.id,
  code: e.code,
  recordClass: e.recordClass,
  scopeNote: e.scopeNote,
  reason: e.reason,
  legalBasis: e.legalBasis,
  reference: e.reference,
  proposedUntil: e.proposedUntil,
  nextReviewAt: e.nextReviewAt,
  lastReviewedAt: e.lastReviewedAt,
  reviewEveryDays: e.reviewEveryDays,
  status: e.status,
  state: R.exceptionState(e, now),
  requestedBy: nameOf(who, e.requestedById, "Unknown"),
  decidedBy: nameOf(who, e.decidedById),
  decidedAt: e.decidedAt,
  decisionNote: e.decisionNote,
  endedAt: e.endedAt,
  endNote: e.endNote,
  createdAt: e.createdAt,
  daysLeft: Math.ceil((e.proposedUntil.getTime() - now.getTime()) / R.DAY),
});
export async function listExceptions(actor: Actor, filter?: string) {
  mayRead(actor);
  const now = new Date();
  const rows = await prisma.dprRetentionException.findMany({
    orderBy: [{ createdAt: "desc" }],
    take: 300,
  });
  const who = await people(rows.flatMap((r) => [r.requestedById, r.decidedById]));
  let items = rows.map((r) => shapeEx(r, who, now));
  if (filter && filter !== "all")
    items = items.filter((i) =>
      filter === "attention"
        ? ["review_due", "lapsed", "requested"].includes(i.state)
        : i.state === filter,
    );
  const count = (s: string) => rows.filter((r) => R.exceptionState(r, now) === s).length;
  return {
    items,
    tally: {
      requested: count("requested"),
      active: count("active"),
      reviewDue: count("review_due"),
      lapsed: count("lapsed"),
      ended: rows.filter((r) => ["released", "revoked", "expired", "rejected"].includes(r.status))
        .length,
    },
  };
}
export async function exceptionDetail(actor: Actor, id: string) {
  mayRead(actor);
  const e = await prisma.dprRetentionException.findUnique({
    where: { id },
    include: { events: { orderBy: { at: "asc" } } },
  });
  if (!e) fail(404, "That exception does not exist.");
  const who = await people([
    e.requestedById,
    e.decidedById,
    e.endedById,
    ...e.events.map((x) => x.actorId),
  ]);
  const rule = await prisma.retentionRule.findUnique({ where: { recordClass: e.recordClass } });
  return {
    ...shapeEx(e, who, new Date()),
    endedBy: nameOf(who, e.endedById),
    rule: rule ? { retainDays: rule.retainDays, action: rule.action, enabled: rule.enabled } : null,
    events: e.events.map((x) => ({
      id: x.id,
      action: x.action,
      note: x.note,
      by: nameOf(who, x.actorId, "System"),
      at: x.at,
    })),
  };
}
export async function requestException(
  actor: Actor,
  b: {
    recordClass: string;
    scopeNote: string;
    reason: string;
    legalBasis: string;
    reference?: string | null;
    proposedUntil: string;
    reviewEveryDays: number;
  },
) {
  mayWork(actor);
  const now = new Date();
  const until = date(b.proposedUntil, "The end date");
  const input = { ...b, proposedUntil: until };
  const bad = R.exceptionProblem(input, now);
  if (bad) fail(400, bad);
  const known = await prisma.retentionRule.findUnique({ where: { recordClass: b.recordClass } });
  if (!known) fail(400, "That record class has no retention rule. Choose one from the list.");
  const dup = await prisma.dprRetentionException.findFirst({
    where: {
      recordClass: b.recordClass,
      scopeNote: b.scopeNote.trim(),
      status: { in: ["requested", "approved"] },
    },
  });
  if (dup) fail(409, `${dup.code} already covers this scope.`);
  const code = await nextCode("RX", "dprRetentionException");
  const e = await prisma.dprRetentionException.create({
    data: {
      code,
      recordClass: b.recordClass,
      scopeNote: b.scopeNote.trim(),
      reason: b.reason.trim(),
      legalBasis: b.legalBasis,
      reference: b.reference?.trim() || null,
      proposedUntil: until,
      reviewEveryDays: b.reviewEveryDays,
      nextReviewAt: R.nextReview(now, b.reviewEveryDays, until),
      requestedById: actor.id,
      events: { create: { action: "requested", note: b.reason.trim(), actorId: actor.id } },
    },
  });
  await audit(actor, "DPR_EXCEPTION_REQUESTED", "DprRetentionException", e.id, {
    code,
    recordClass: b.recordClass,
  });
  await notify(
    await deciderIds(),
    `Retention exception ${code} needs a decision`,
    `${b.recordClass}: ${b.reason.trim().slice(0, 140)}`,
  );
  return { id: e.id, code };
}
async function loadEx(id: string) {
  const e = await prisma.dprRetentionException.findUnique({ where: { id } });
  if (!e) fail(404, "That exception does not exist.");
  return e;
}
export async function decideException(actor: Actor, id: string, approve: boolean, note: string) {
  mayDecide(actor);
  const e = await loadEx(id);
  if (!R.canMove(e.status, approve ? "approved" : "rejected"))
    fail(409, `This exception is ${e.status}; it can no longer be decided.`);
  if (R.selfApproval(e.requestedById, actor.id))
    fail(403, "You asked for this exception, so someone else must decide it.");
  if (note.trim().length < 10) fail(400, "Give a decision note of at least 10 characters.");
  if (approve && e.proposedUntil.getTime() <= Date.now())
    fail(409, "The end date has already passed. Ask for a new exception.");
  const now = new Date();
  await prisma.dprRetentionException.update({
    where: { id },
    data: {
      status: approve ? "approved" : "rejected",
      decidedById: actor.id,
      decidedAt: now,
      decisionNote: note.trim(),
      nextReviewAt: approve
        ? R.nextReview(now, e.reviewEveryDays, e.proposedUntil)
        : e.nextReviewAt,
      events: {
        create: { action: approve ? "approved" : "rejected", note: note.trim(), actorId: actor.id },
      },
    },
  });
  await audit(
    actor,
    approve ? "DPR_EXCEPTION_APPROVED" : "DPR_EXCEPTION_REJECTED",
    "DprRetentionException",
    id,
    { code: e.code },
  );
  await notify(
    [e.requestedById],
    `Retention exception ${e.code} ${approve ? "approved" : "rejected"}`,
    note.trim(),
  );
  return { ok: true, status: approve ? "approved" : "rejected" };
}
export async function reviewException(
  actor: Actor,
  id: string,
  note: string,
  extendUntil?: string | null,
) {
  mayWork(actor);
  const e = await loadEx(id);
  if (e.status !== "approved") fail(409, "Only an approved exception can be reviewed.");
  if (note.trim().length < 10) fail(400, "Write what you checked, in at least 10 characters.");
  const now = new Date();
  let until = e.proposedUntil;
  if (extendUntil) {
    mayDecide(actor);
    until = date(extendUntil, "The new end date");
    if (until.getTime() <= e.proposedUntil.getTime())
      fail(400, "The new end date must be later than the current one.");
    const bad = R.exceptionProblem(
      {
        recordClass: e.recordClass,
        scopeNote: e.scopeNote,
        reason: e.reason,
        legalBasis: e.legalBasis,
        reference: e.reference,
        proposedUntil: until,
        reviewEveryDays: e.reviewEveryDays,
      },
      now,
    );
    if (bad) fail(400, bad);
  } else if (e.proposedUntil.getTime() < now.getTime())
    fail(409, "This exception has lapsed. Extend it (Principal) or release the records.");
  await prisma.dprRetentionException.update({
    where: { id },
    data: {
      lastReviewedAt: now,
      proposedUntil: until,
      nextReviewAt: R.nextReview(now, e.reviewEveryDays, until),
      events: {
        create: {
          action: extendUntil ? "extended" : "reviewed",
          note: note.trim(),
          actorId: actor.id,
        },
      },
    },
  });
  await audit(
    actor,
    extendUntil ? "DPR_EXCEPTION_EXTENDED" : "DPR_EXCEPTION_REVIEWED",
    "DprRetentionException",
    id,
    { code: e.code },
  );
  return { ok: true };
}
export async function endException(
  actor: Actor,
  id: string,
  kind: "released" | "revoked",
  note: string,
) {
  mayWork(actor);
  const e = await loadEx(id);
  if (!R.canMove(e.status, kind)) fail(409, `A ${e.status} exception cannot be ${kind}.`);
  if (kind === "revoked") mayDecide(actor);
  if (note.trim().length < 10) fail(400, "Say why, in at least 10 characters.");
  await prisma.dprRetentionException.update({
    where: { id },
    data: {
      status: kind,
      endedAt: new Date(),
      endedById: actor.id,
      endNote: note.trim(),
      events: { create: { action: kind, note: note.trim(), actorId: actor.id } },
    },
  });
  await audit(actor, `DPR_EXCEPTION_${kind.toUpperCase()}`, "DprRetentionException", id, {
    code: e.code,
  });
  return { ok: true, status: kind };
}
/** Marks approved exceptions whose end date has passed as expired, so the retention job stops holding them. Safe to call repeatedly. */
export async function sweepExpired(actor: Actor) {
  mayWork(actor);
  const due = await prisma.dprRetentionException.findMany({
    where: { status: "approved", proposedUntil: { lt: new Date() } },
  });
  for (const e of due)
    await prisma.dprRetentionException.update({
      where: { id: e.id },
      data: {
        status: "expired",
        endedAt: new Date(),
        endNote: "Reached its end date.",
        events: { create: { action: "expired", note: "Reached its end date.", actorId: actor.id } },
      },
    });
  if (due.length)
    await audit(actor, "DPR_EXCEPTIONS_SWEPT", "DprRetentionException", "sweep", {
      count: due.length,
    });
  return { expired: due.length };
}
/** For the retention job: record classes currently held by an approved exception. */
export async function heldClasses(): Promise<string[]> {
  const rows = await prisma.dprRetentionException.findMany({
    where: { status: "approved", proposedUntil: { gte: new Date() } },
    select: { recordClass: true },
  });
  return [...new Set(rows.map((r) => r.recordClass))];
}

// ===================== DPR-042 notification assessment =====================
const shapeNA = (a: any, who: Map<string, any>, now: Date) => ({
  id: a.id,
  code: a.code,
  title: a.title,
  summary: a.summary,
  incidentRef: a.incidentRef,
  discoveredAt: a.discoveredAt,
  containedAt: a.containedAt,
  dataCategories: a.dataCategories as string[],
  subjectGroups: a.subjectGroups as { group: string; count: number }[],
  totalSubjects: a.totalSubjects,
  factors: a.factors as R.Factors,
  score: a.score,
  recommendation: a.recommendation,
  reasons: (a.reasons as string[] | null) ?? [],
  decision: a.decision,
  decisionRationale: a.decisionRationale,
  decidedBy: nameOf(who, a.decidedById),
  decidedAt: a.decidedAt,
  odpcDeadline: a.odpcDeadline,
  odpcNotifiedAt: a.odpcNotifiedAt,
  odpcReference: a.odpcReference,
  clock: R.odpcClock(a.odpcDeadline, a.odpcNotifiedAt, now),
  subjectsNotifiedAt: a.subjectsNotifiedAt,
  subjectsNotice: a.subjectsNotice,
  status: a.status,
  createdBy: nameOf(who, a.createdById),
  createdAt: a.createdAt,
});
export async function incidentChoices(actor: Actor) {
  mayRead(actor);
  const rows = await prisma.securityIncident.findMany({
    where: { affectsPersonalData: true },
    orderBy: { detectedAt: "desc" },
    take: 60,
    select: {
      id: true,
      ref: true,
      title: true,
      description: true,
      detectedAt: true,
      containedAt: true,
    },
  });
  const used = new Set(
    (
      await prisma.dprNotificationAssessment.findMany({
        where: { incidentRef: { not: null } },
        select: { incidentRef: true },
      })
    ).map((x) => x.incidentRef),
  );
  return rows.map((r) => ({ ...r, assessed: used.has(r.id) }));
}
export async function odpcDraft(actor: Actor, id: string) {
  mayRead(actor);
  const a = await prisma.dprNotificationAssessment.findUnique({ where: { id } });
  if (!a) fail(404, "That assessment does not exist.");
  const env = process.env;
  const org = {
    name: env.COLLEGE_NAME?.trim() || "[college name needed]",
    registrationNo: env.ODPC_REGISTRATION_NO?.trim() || undefined,
    dpoName: env.DPO_NAME?.trim() || undefined,
    dpoEmail: env.DPO_EMAIL?.trim() || undefined,
    dpoPhone: env.DPO_PHONE?.trim() || undefined,
  };
  const notice = buildOdpcNotice(
    {
      code: a.code,
      title: a.title,
      summary: a.summary,
      discoveredAt: a.discoveredAt,
      containedAt: a.containedAt,
      dataCategories: a.dataCategories as string[],
      subjectGroups: a.subjectGroups as { group: string; count: number }[],
      totalSubjects: a.totalSubjects,
      factors: a.factors as R.Factors,
      score: a.score,
      recommendation: a.recommendation,
      decision: a.decision,
      decisionRationale: a.decisionRationale,
      odpcDeadline: a.odpcDeadline,
      odpcNotifiedAt: a.odpcNotifiedAt,
      subjectsNotifiedAt: a.subjectsNotifiedAt,
    },
    org,
  );
  await audit(actor, "DPR_ODPC_DRAFT_PREPARED", "DprNotificationAssessment", a.id, {
    code: a.code,
    missing: notice.missing.length,
  });
  return notice;
}
export async function listAssessments(actor: Actor) {
  mayRead(actor);
  const now = new Date();
  const rows = await prisma.dprNotificationAssessment.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const who = await people(rows.flatMap((r) => [r.createdById, r.decidedById]));
  const items = rows.map((r) => shapeNA(r, who, now));
  return {
    items,
    tally: {
      open: items.filter((i) => i.status !== "closed").length,
      awaitingDecision: items.filter((i) => i.status === "assessed").length,
      odpcOverdue: items.filter((i) => i.clock.state === "overdue" && !i.odpcNotifiedAt).length,
      dueSoon: items.filter((i) => i.clock.state === "due_soon").length,
    },
  };
}
export async function assessmentDetail(actor: Actor, id: string) {
  mayRead(actor);
  const a = await prisma.dprNotificationAssessment.findUnique({
    where: { id },
    include: { events: { orderBy: { at: "asc" } } },
  });
  if (!a) fail(404, "That assessment does not exist.");
  const who = await people([a.createdById, a.decidedById, ...a.events.map((e) => e.actorId)]);
  return {
    ...shapeNA(a, who, new Date()),
    events: a.events.map((e) => ({
      id: e.id,
      action: e.action,
      note: e.note,
      by: nameOf(who, e.actorId, "System"),
      at: e.at,
    })),
    categoryOptions: [...R.SENSITIVE, "contact", "academic", "employment", "attendance", "login"],
  };
}
type NAInput = {
  title: string;
  summary: string;
  incidentId?: string | null;
  discoveredAt: string;
  containedAt?: string | null;
  dataCategories: string[];
  subjectGroups: { group: string; count: number }[];
  factors: R.Factors;
};
function prepNA(b: NAInput) {
  const discovered = date(b.discoveredAt, "The discovery time");
  if (discovered.getTime() > Date.now() + 3_600_000)
    fail(400, "The discovery time cannot be in the future.");
  const contained = b.containedAt ? date(b.containedAt, "The containment time") : null;
  if (contained && contained.getTime() < discovered.getTime())
    fail(400, "Containment cannot be before discovery.");
  const total = b.subjectGroups.reduce((s, g) => s + Math.max(0, Math.floor(g.count)), 0);
  const sc = R.scoreAssessment(b.factors, b.dataCategories, total);
  return { discovered, contained, total, sc };
}
export async function createAssessment(actor: Actor, b: NAInput) {
  mayWork(actor);
  if (b.title.trim().length < 5) fail(400, "Give the assessment a short title.");
  if (b.summary.trim().length < 20) fail(400, "Describe what happened in at least 20 characters.");
  if (b.incidentId) {
    const inc = await prisma.securityIncident.findUnique({
      where: { id: b.incidentId },
      select: { id: true },
    });
    if (!inc) fail(400, "That incident does not exist.");
    const dup = await prisma.dprNotificationAssessment.findFirst({
      where: { incidentRef: b.incidentId },
      select: { code: true },
    });
    if (dup) fail(409, `${dup.code} already assesses that incident.`);
  }
  const p = prepNA(b);
  const code = await nextCode("NA", "dprNotificationAssessment");
  const a = await prisma.dprNotificationAssessment.create({
    data: {
      code,
      title: b.title.trim(),
      summary: b.summary.trim(),
      incidentRef: b.incidentId ?? null,
      discoveredAt: p.discovered,
      containedAt: p.contained,
      dataCategories: b.dataCategories,
      subjectGroups: b.subjectGroups,
      totalSubjects: p.total,
      factors: b.factors,
      score: p.sc.score,
      recommendation: p.sc.recommendation,
      reasons: p.sc.reasons,
      odpcDeadline: R.odpcDeadline(p.discovered),
      status: p.sc.recommendation === "need_more_information" ? "draft" : "assessed",
      createdById: actor.id,
      events: {
        create: {
          action: "created",
          note: `Score ${p.sc.score}: ${p.sc.recommendation}`,
          actorId: actor.id,
        },
      },
    },
  });
  await audit(actor, "DPR_ASSESSMENT_CREATED", "DprNotificationAssessment", a.id, {
    code,
    score: p.sc.score,
  });
  await notify(
    await deciderIds(),
    `Notification assessment ${code} created`,
    `${b.title.trim()}: ODPC deadline ${R.odpcDeadline(p.discovered).toISOString().slice(0, 16)}Z`,
  );
  return { id: a.id, code, score: p.sc.score, recommendation: p.sc.recommendation };
}
export async function reassess(actor: Actor, id: string, b: NAInput) {
  mayWork(actor);
  const a = await prisma.dprNotificationAssessment.findUnique({ where: { id } });
  if (!a) fail(404, "That assessment does not exist.");
  if (["decided", "notified", "closed"].includes(a.status))
    fail(409, "A decided assessment cannot be changed. Record new facts as a note.");
  const p = prepNA(b);
  await prisma.dprNotificationAssessment.update({
    where: { id },
    data: {
      title: b.title.trim(),
      summary: b.summary.trim(),
      discoveredAt: p.discovered,
      containedAt: p.contained,
      dataCategories: b.dataCategories,
      subjectGroups: b.subjectGroups,
      totalSubjects: p.total,
      factors: b.factors,
      score: p.sc.score,
      recommendation: p.sc.recommendation,
      reasons: p.sc.reasons,
      odpcDeadline: R.odpcDeadline(p.discovered),
      status: p.sc.recommendation === "need_more_information" ? "draft" : "assessed",
      events: {
        create: {
          action: "reassessed",
          note: `Score ${p.sc.score}: ${p.sc.recommendation}`,
          actorId: actor.id,
        },
      },
    },
  });
  await audit(actor, "DPR_ASSESSMENT_REASSESSED", "DprNotificationAssessment", id, {
    score: p.sc.score,
  });
  return { ok: true, score: p.sc.score, recommendation: p.sc.recommendation };
}
export async function decideAssessment(
  actor: Actor,
  id: string,
  decision: string,
  rationale: string,
) {
  mayDecide(actor);
  const a = await prisma.dprNotificationAssessment.findUnique({ where: { id } });
  if (!a) fail(404, "That assessment does not exist.");
  if (a.status !== "assessed")
    fail(
      409,
      a.status === "draft"
        ? "Complete the assessment first: it needs categories and affected people."
        : "This assessment already has a decision.",
    );
  const bad = R.decisionProblem(decision, rationale, a.recommendation);
  if (bad) fail(400, bad);
  const draft =
    decision === "notify_subjects"
      ? R.subjectNoticeDraft({
          title: a.title,
          discoveredAt: a.discoveredAt,
          dataCategories: a.dataCategories as string[],
          contact: "the Data Protection Officer",
        })
      : null;
  await prisma.dprNotificationAssessment.update({
    where: { id },
    data: {
      decision,
      decisionRationale: rationale.trim(),
      decidedById: actor.id,
      decidedAt: new Date(),
      status: "decided",
      subjectsNotice: draft,
      events: {
        create: { action: "decided", note: `${decision}: ${rationale.trim()}`, actorId: actor.id },
      },
    },
  });
  await audit(actor, "DPR_ASSESSMENT_DECIDED", "DprNotificationAssessment", id, {
    decision,
    recommended: a.recommendation,
  });
  return { ok: true, decision, subjectsNotice: draft };
}
export async function recordOdpc(actor: Actor, id: string, reference: string, notifiedAt: string) {
  mayWork(actor);
  const a = await prisma.dprNotificationAssessment.findUnique({ where: { id } });
  if (!a) fail(404, "That assessment does not exist.");
  if (a.status === "assessed" || a.status === "draft") fail(409, "Record the decision first.");
  if (a.decision === "no_notification")
    fail(409, "The decision was not to notify, so there is nothing to record.");
  if (a.odpcNotifiedAt) fail(409, "The ODPC notification is already recorded.");
  if (reference.trim().length < 3) fail(400, "Enter the ODPC acknowledgement reference.");
  const when = date(notifiedAt, "The notification time");
  if (when.getTime() < a.discoveredAt.getTime())
    fail(400, "Notification cannot be before discovery.");
  const clock = R.odpcClock(a.odpcDeadline, when, new Date());
  await prisma.dprNotificationAssessment.update({
    where: { id },
    data: {
      odpcNotifiedAt: when,
      odpcReference: reference.trim(),
      status: a.decision === "notify_subjects" ? "decided" : "notified",
      events: {
        create: {
          action: "odpc_notified",
          note: `${reference.trim()} (${clock.state})`,
          actorId: actor.id,
        },
      },
    },
  });
  await audit(actor, "DPR_ODPC_NOTIFIED", "DprNotificationAssessment", id, {
    reference: reference.trim(),
    late: clock.state === "overdue",
  });
  return { ok: true, clock };
}
export async function recordSubjectsNotified(actor: Actor, id: string, notice: string) {
  mayWork(actor);
  const a = await prisma.dprNotificationAssessment.findUnique({ where: { id } });
  if (!a) fail(404, "That assessment does not exist.");
  if (a.decision !== "notify_subjects")
    fail(409, "The decision was not to notify the people affected.");
  if (!a.odpcNotifiedAt) fail(409, "Record the ODPC notification first.");
  if (notice.trim().length < 50) fail(400, "The notice text must be at least 50 characters.");
  await prisma.dprNotificationAssessment.update({
    where: { id },
    data: {
      subjectsNotifiedAt: new Date(),
      subjectsNotice: notice.trim(),
      status: "notified",
      events: { create: { action: "subjects_notified", actorId: actor.id } },
    },
  });
  await audit(actor, "DPR_SUBJECTS_NOTIFIED", "DprNotificationAssessment", id);
  return { ok: true };
}
export async function closeAssessment(actor: Actor, id: string, note: string) {
  mayDecide(actor);
  const a = await prisma.dprNotificationAssessment.findUnique({ where: { id } });
  if (!a) fail(404, "That assessment does not exist.");
  const done =
    a.decision === "no_notification" ||
    (a.decision === "notify_odpc_only" && a.odpcNotifiedAt) ||
    (a.decision === "notify_subjects" && a.subjectsNotifiedAt);
  if (a.status === "closed") fail(409, "Already closed.");
  if (!done) fail(409, "Finish the notifications the decision requires before closing.");
  if (note.trim().length < 10) fail(400, "Add a closing note of at least 10 characters.");
  await prisma.dprNotificationAssessment.update({
    where: { id },
    data: {
      status: "closed",
      events: { create: { action: "closed", note: note.trim(), actorId: actor.id } },
    },
  });
  await audit(actor, "DPR_ASSESSMENT_CLOSED", "DprNotificationAssessment", id);
  return { ok: true };
}

// ===================== DPR-049 contract renewal / termination =====================
const shapeCC = (c: any, p: any, who: Map<string, any>, now: Date) => ({
  id: c.id,
  code: c.code,
  kind: c.kind,
  status: c.status,
  dueOn: c.dueOn,
  overdue: c.status === "open" && c.dueOn.getTime() < now.getTime(),
  processor: p
    ? {
        id: p.id,
        name: p.name,
        service: p.service,
        country: p.country,
        riskTier: p.riskTier,
        status: p.status,
        dpaExpiresOn: p.dpaExpiresOn,
      }
    : null,
  items: c.items as R.CheckItem[],
  summary: R.checkSummary(c.items as R.CheckItem[]),
  outcome: c.outcome,
  conditions: c.conditions,
  newExpiresOn: c.newExpiresOn,
  openedBy: nameOf(who, c.openedById),
  completedBy: nameOf(who, c.completedById),
  completedAt: c.completedAt,
  createdAt: c.createdAt,
});
export async function contractBoard(actor: Actor) {
  mayRead(actor);
  const now = new Date();
  const [procs, checks] = await Promise.all([
    prisma.processorRecord.findMany({ orderBy: { name: "asc" } }),
    prisma.dprContractCheck.findMany({ orderBy: { createdAt: "desc" }, take: 300 }),
  ]);
  const who = await people(checks.flatMap((c) => [c.openedById, c.completedById]));
  const byId = new Map(procs.map((p) => [p.id, p]));
  const open = new Set(checks.filter((c) => c.status === "open").map((c) => c.processorId));
  const processors = procs.map((p) => ({
    id: p.id,
    name: p.name,
    service: p.service,
    country: p.country,
    riskTier: p.riskTier,
    status: p.status,
    dpaExpiresOn: p.dpaExpiresOn,
    band: R.expiryBand(p.dpaExpiresOn, now),
    hasOpenCheck: open.has(p.id),
    renewBy: p.dpaExpiresOn ? R.renewalDue(p.dpaExpiresOn) : null,
  }));
  return {
    processors,
    needsRenewal: processors.filter(
      (p) =>
        p.status === "active" &&
        ["expired", "within_30", "within_90"].includes(p.band) &&
        !p.hasOpenCheck,
    ),
    checks: checks.map((c) => shapeCC(c, byId.get(c.processorId), who, now)),
    tally: {
      open: checks.filter((c) => c.status === "open").length,
      overdue: checks.filter((c) => c.status === "open" && c.dueOn.getTime() < now.getTime())
        .length,
      noExpiry: processors.filter((p) => p.status === "active" && !p.dpaExpiresOn).length,
    },
  };
}
export async function openCheck(
  actor: Actor,
  processorId: string,
  kind: "renewal" | "termination",
  dueOn?: string | null,
) {
  mayWork(actor);
  const p = await prisma.processorRecord.findUnique({ where: { id: processorId } });
  if (!p) fail(404, "That processor is not in the register.");
  if (kind === "termination" && p.status === "retired")
    fail(409, "This processor is already retired.");
  const dup = await prisma.dprContractCheck.findFirst({
    where: { processorId, kind, status: "open" },
    select: { code: true },
  });
  if (dup) fail(409, `${dup.code} is already open for this processor.`);
  const now = new Date();
  const due = dueOn
    ? date(dueOn, "The due date")
    : kind === "renewal" && p.dpaExpiresOn
      ? R.renewalDue(p.dpaExpiresOn)
      : new Date(now.getTime() + 30 * R.DAY);
  const code = await nextCode("CC", "dprContractCheck");
  const c = await prisma.dprContractCheck.create({
    data: {
      code,
      processorId,
      kind,
      dueOn: due,
      items: R.newItems(kind) as never,
      openedById: actor.id,
      events: { create: { action: "opened", actorId: actor.id } },
    },
  });
  await audit(actor, "DPR_CONTRACT_CHECK_OPENED", "DprContractCheck", c.id, {
    code,
    kind,
    processor: p.name,
  });
  return { id: c.id, code };
}
export async function markItem(
  actor: Actor,
  id: string,
  key: string,
  state: "pass" | "fail" | "na" | "pending",
  note?: string,
) {
  mayWork(actor);
  const c = await prisma.dprContractCheck.findUnique({ where: { id } });
  if (!c) fail(404, "That check does not exist.");
  if (c.status !== "open") fail(409, "This check is closed.");
  const items = c.items as R.CheckItem[];
  const it = items.find((i) => i.key === key);
  if (!it) fail(400, "That item is not on this checklist.");
  if (state === "fail" && (note ?? "").trim().length < 5)
    fail(400, "Say what is wrong when marking an item as failed.");
  if (state === "na" && it.mandatory && (note ?? "").trim().length < 10)
    fail(
      400,
      "A mandatory item can be 'not applicable' only with a reason of at least 10 characters.",
    );
  it.state = state;
  it.note = note?.trim() || undefined;
  it.by = actor.id;
  it.at = new Date().toISOString();
  await prisma.dprContractCheck.update({
    where: { id },
    data: {
      items: items as never,
      events: {
        create: {
          action: `item_${state}`,
          note: `${it.label}${note ? `: ${note.trim()}` : ""}`,
          actorId: actor.id,
        },
      },
    },
  });
  return { summary: R.checkSummary(items) };
}
export async function completeCheck(
  actor: Actor,
  id: string,
  b: { outcome: string; conditions?: string | null; newExpiresOn?: string | null },
) {
  mayWork(actor);
  const c = await prisma.dprContractCheck.findUnique({ where: { id } });
  if (!c) fail(404, "That check does not exist.");
  if (c.status !== "open") fail(409, "This check is already closed.");
  const p = await prisma.processorRecord.findUnique({ where: { id: c.processorId } });
  if (!p) fail(404, "The processor is no longer in the register.");
  const kind = c.kind as "renewal" | "termination";
  const exp = b.newExpiresOn ? date(b.newExpiresOn, "The new expiry date") : null;
  const now = new Date();
  const bad = R.completionProblem(
    c.items as R.CheckItem[],
    { kind, outcome: b.outcome, conditions: b.conditions, newExpiresOn: exp },
    now,
  );
  if (bad) fail(400, bad);
  // Renewal or termination both need someone other than the person who opened the check.
  if (c.openedById === actor.id)
    fail(403, "Someone other than the person who opened this check must complete it.");
  const failedAny = R.checkSummary(c.items as R.CheckItem[]).failed > 0;
  await prisma.$transaction(async (tx) => {
    await tx.dprContractCheck.update({
      where: { id },
      data: {
        status:
          b.outcome === "do_not_renew" || kind === "termination"
            ? "completed"
            : failedAny
              ? "completed"
              : "passed",
        outcome: b.outcome,
        conditions: b.conditions?.trim() || null,
        newExpiresOn: exp,
        completedById: actor.id,
        completedAt: now,
        events: { create: { action: "completed", note: b.outcome, actorId: actor.id } },
      },
    });
    if (kind === "termination")
      await tx.processorRecord.update({
        where: { id: p.id },
        data: { status: "retired", lastReviewedAt: now },
      });
    else if (b.outcome === "do_not_renew")
      await tx.processorRecord.update({ where: { id: p.id }, data: { lastReviewedAt: now } }); // stays active until a termination check closes
    else
      await tx.processorRecord.update({
        where: { id: p.id },
        data: { dpaExpiresOn: exp, lastReviewedAt: now },
      });
  });
  await audit(actor, "DPR_CONTRACT_CHECK_COMPLETED", "DprContractCheck", id, {
    kind,
    outcome: b.outcome,
    processor: p.name,
  });
  return { ok: true, outcome: b.outcome };
}
export async function waiveCheck(actor: Actor, id: string, reason: string) {
  mayDecide(actor);
  const c = await prisma.dprContractCheck.findUnique({ where: { id } });
  if (!c) fail(404, "That check does not exist.");
  if (c.status !== "open") fail(409, "This check is already closed.");
  if (c.openedById === actor.id)
    fail(403, "Someone other than the person who opened this check must waive it.");
  if (reason.trim().length < 20) fail(400, "Give a reason of at least 20 characters.");
  await prisma.dprContractCheck.update({
    where: { id },
    data: {
      status: "waived",
      completedById: actor.id,
      completedAt: new Date(),
      conditions: reason.trim(),
      events: { create: { action: "waived", note: reason.trim(), actorId: actor.id } },
    },
  });
  await audit(actor, "DPR_CONTRACT_CHECK_WAIVED", "DprContractCheck", id);
  return { ok: true };
}
export async function checkEvents(actor: Actor, id: string) {
  mayRead(actor);
  const ev = await prisma.dprContractCheckEvent.findMany({
    where: { checkId: id },
    orderBy: { at: "asc" },
  });
  const who = await people(ev.map((e) => e.actorId));
  return ev.map((e) => ({
    id: e.id,
    action: e.action,
    note: e.note,
    by: nameOf(who, e.actorId, "System"),
    at: e.at,
  }));
}
