import { conflict, ensure, forbidden, notFound } from "../core/service";
import type { Actor } from "../core/types";
import { C, C2 } from "../runtime/collections";
import {
  DAY_MS,
  queueNotification,
  type DecisionDoc,
  type EvidenceDoc,
  type PersonDoc,
  type PortfolioDoc,
  type ReviewDoc,
  type StaffDoc,
} from "../runtime/domain";
import type { FeedbackDoc } from "../services/cont/POE-CONT-004";
import * as L from "./learner";

/* ------------------------------------------------------------------------------------------------
 * Assessor workspace read models and actions: the review queue, one portfolio under review, and the
 * actions an assessor takes (accept / return / reject evidence, record criterion decisions, hand over,
 * return the whole portfolio). Every action goes through an existing rule service where one exists
 * (ASSR-009/010/011 checks, CONT-004 feedback, AUD-008 decisions, CORE-010 lifecycle); the BFF adds
 * only what no service persisted (the evidence status change, the handover). Wording is never built
 * here: the client turns kinds and params into plain words.
 * ---------------------------------------------------------------------------------------------- */

export type Ctx = L.Ctx;
const ASSESSOR_ROLES = ["internal_assessor", "rpl_assessor", "external_assessor"];
const COORD_ROLES = ["programme_coordinator", "centre_manager"];
export const isAssessor = (a: Actor) => a.roles.some((r) => ASSESSOR_ROLES.includes(r));
export const isCoordinator = (a: Actor) => a.roles.some((r) => COORD_ROLES.includes(r));
const svc = (c: Ctx, code: string, input: unknown) =>
  c.app.rt.call(code, input, c.actor) as Promise<any>;
const nowMs = (c: Ctx) => c.app.rt.clock().getTime();
const dayDiff = (a: number, b: number) => Math.floor((a - b) / DAY_MS);
const personName = (c: Ctx, id?: string) => L.nameOf(c, id) ?? id ?? null;

export const RETURN_REASONS = [
  "unclear",
  "not_enough",
  "not_own_work",
  "out_of_date",
  "wrong_criterion",
  "other",
] as const;
export const REJECT_REASONS = [
  "not_authentic",
  "not_relevant",
  "unsafe_content",
  "duplicate",
  "other",
] as const;
const DEFAULT_OUTCOMES = [
  { value: "competent", label: "Competent", competent: true },
  { value: "not_yet_competent", label: "Not yet competent", competent: false },
];

function outcomes(c: Ctx) {
  const v = c.app.store.get<{
    verified?: boolean;
    outcomes?: Array<{ value: string; label: string; competent: boolean }>;
  }>(C.config, "outcome-vocabulary");
  return v?.verified && v.outcomes?.length
    ? v.outcomes.map((o) => ({ value: o.value, label: o.label, competent: !!o.competent }))
    : DEFAULT_OUTCOMES;
}

function portfolioOf(c: Ctx, id: string): PortfolioDoc {
  const p = c.app.store.get<PortfolioDoc>(C.portfolio, id);
  if (!p) throw notFound("portfolio not found");
  return p;
}
/** Staff may look at a portfolio they are assigned to; coordinators may look at any. Nobody else. */
function canLook(c: Ctx, p: PortfolioDoc) {
  return isCoordinator(c.actor) || (isAssessor(c.actor) && p.assessorId === c.actor.id);
}
function assertLook(c: Ctx, p: PortfolioDoc) {
  if (!canLook(c, p)) throw forbidden("this portfolio is not assigned to you");
}
function assertAssigned(c: Ctx, p: PortfolioDoc) {
  if (!isAssessor(c.actor) || p.assessorId !== c.actor.id)
    throw forbidden("only the assigned assessor can do this");
  if (p.state !== "under_review") throw conflict(`this portfolio is ${p.state}, not under review`);
}

const WEEK = 7 * DAY_MS;

/* ------------------------------------------------------------------ queue */
interface QueueRow {
  reviewId: string;
  portfolioId: string;
  learner: { id: string; name: string };
  unit: { code: string | null; title: string } | null;
  evidenceCount: number;
  waitingCount: number;
  status: "waiting" | "overdue" | "resubmitted" | "decided";
  overdueDays: number;
  dueAt: string | null;
  assessor: { id: string; name: string | null };
  decidedAt?: string;
}

export function reviewQueue(c: Ctx, query: URLSearchParams) {
  if (!isAssessor(c.actor) && !isCoordinator(c.actor)) throw forbidden("not a review role");
  const all = isCoordinator(c.actor);
  const t = nowMs(c);
  const reviews = c.app.store
    .list<ReviewDoc>(C.review, (r) => r.status === "open" && (all || r.assessorId === c.actor.id))
    .map((x) => x.doc);
  const rows: QueueRow[] = [];
  for (const r of reviews) {
    const p = c.app.store.get<PortfolioDoc>(C.portfolio, r.portfolioId);
    if (!p) continue;
    const f = L.loadFacts(c, p);
    const waiting = f.evidence.filter((e) => e.status === "submitted" || e.status === "staged");
    const live = f.evidence.filter((e) => L.LIVE.has(e.status));
    const perUnit = new Map<string, number>();
    for (const e of waiting)
      for (const cid of e.criterionIds ?? []) {
        const k = f.criteria.find((x) => x.id === cid);
        if (k) perUnit.set(k.unitId, (perUnit.get(k.unitId) ?? 0) + 1);
      }
    const focusId = [...perUnit.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? f.units[0]?.id;
    const u = f.units.find((x) => x.id === focusId);
    const overdueDays = Math.max(0, dayDiff(t, Date.parse(r.dueAt)));
    const resub =
      (p.stateHistory ?? []).some((h) => h.to === "returned") ||
      f.evidence.some((e) => (e.version ?? 1) > 1 && e.status === "submitted");
    rows.push({
      reviewId: r.id,
      portfolioId: p.id,
      learner: { id: p.learnerId, name: personName(c, p.learnerId) ?? p.learnerId },
      unit: u ? { code: u.code ?? null, title: u.title } : null,
      evidenceCount: live.length,
      waitingCount: waiting.length,
      status: overdueDays > 0 ? "overdue" : resub ? "resubmitted" : "waiting",
      overdueDays,
      dueAt: r.dueAt,
      assessor: { id: r.assessorId, name: personName(c, r.assessorId) },
    });
  }
  // Decided this week: one row per portfolio the person decided on in the last 7 days.
  const decided = new Map<string, QueueRow>();
  for (const { doc: d } of c.app.store.list<DecisionDoc>(
    C.decision,
    (x) =>
      x.status !== "corrected" &&
      t - Date.parse(x.decidedAt) < WEEK &&
      (all || x.decidedBy === c.actor.id),
  )) {
    const p = c.app.store.get<PortfolioDoc>(C.portfolio, d.portfolioId);
    if (!p) continue;
    const cur = decided.get(p.id);
    if (!cur || d.decidedAt > (cur.decidedAt ?? ""))
      decided.set(p.id, {
        reviewId: "",
        portfolioId: p.id,
        learner: { id: p.learnerId, name: personName(c, p.learnerId) ?? p.learnerId },
        unit: null,
        evidenceCount: 0,
        waitingCount: 0,
        status: "decided",
        overdueDays: 0,
        dueAt: null,
        assessor: { id: d.decidedBy, name: personName(c, d.decidedBy) },
        decidedAt: d.decidedAt,
      });
  }
  const counts = {
    waiting: rows.length,
    overdue: rows.filter((r) => r.status === "overdue").length,
    resubmitted: rows.filter((r) => r.status === "resubmitted").length,
    decided: decided.size,
  };
  const tab = query.get("tab") ?? "waiting";
  const unit = query.get("unit");
  const sort = query.get("sort") ?? "oldest";
  const q = (query.get("q") ?? "").trim().toLowerCase();
  let list =
    tab === "decided"
      ? [...decided.values()]
      : tab === "overdue"
        ? rows.filter((r) => r.status === "overdue")
        : tab === "resubmitted"
          ? rows.filter((r) => r.status === "resubmitted")
          : rows;
  if (unit) list = list.filter((r) => r.unit?.code === unit || r.unit?.title === unit);
  if (q)
    list = list.filter((r) =>
      `${r.learner.name} ${r.unit?.title ?? ""} ${r.unit?.code ?? ""}`.toLowerCase().includes(q),
    );
  list.sort(
    sort === "learner"
      ? (a, b) => a.learner.name.localeCompare(b.learner.name)
      : tab === "decided"
        ? (a, b) => (b.decidedAt ?? "").localeCompare(a.decidedAt ?? "")
        : (a, b) => (a.dueAt ?? "").localeCompare(b.dueAt ?? ""),
  );
  const staff = c.app.store.get<StaffDoc>(C.staff, c.actor.id);
  const open = reviews.filter((r) => r.assessorId === c.actor.id).length;
  const units = [
    ...new Map(
      rows
        .filter((r) => r.unit)
        .map((r) => [
          r.unit!.code ?? r.unit!.title,
          {
            id: r.unit!.code ?? r.unit!.title,
            title: `${r.unit!.code ? r.unit!.code + " · " : ""}${r.unit!.title}`,
          },
        ]),
    ).values(),
  ];
  return {
    scope: all ? "all" : "mine",
    counts,
    capacity: staff ? { open, capacity: staff.capacity } : null,
    units,
    rows: list,
    canHandOver: true,
  };
}

/* ------------------------------------------------------------------ one portfolio */
export function reviewPortfolio(c: Ctx, id: string, opts: { bypass?: boolean } = {}) {
  const p = portfolioOf(c, id);
  if (!opts.bypass) assertLook(c, p);
  const f = L.loadFacts(c, p);
  const byC = L.evidenceByCriterion(f);
  const decisions = c.app.store
    .list<DecisionDoc>(C.decision, (d) => d.portfolioId === p.id)
    .map((x) => x.doc)
    .sort((a, b) => a.decidedAt.localeCompare(b.decidedAt));
  const latest = new Map<string, DecisionDoc>();
  for (const d of decisions)
    if (d.status !== "corrected" && d.criterionId) latest.set(d.criterionId, d);
  const review =
    c.app.store.list<ReviewDoc>(C.review, (r) => r.portfolioId === p.id && r.status === "open")[0]
      ?.doc ?? null;
  const person = c.app.store.get<PersonDoc>(C.person, p.learnerId);
  const assigned = isAssessor(c.actor) && p.assessorId === c.actor.id && p.state === "under_review";
  const evidence = f.evidence
    .filter((e) => e.status !== "draft")
    .sort((a, b) => (a.submittedAt ?? a.collectedAt).localeCompare(b.submittedAt ?? b.collectedAt))
    .map((e) => {
      const crit = (e.criterionIds ?? [])
        .map((cid) => f.criteria.find((k) => k.id === cid))
        .filter(Boolean) as typeof f.criteria;
      return {
        id: e.id,
        title: e.title,
        kind: L.KIND(e.mime),
        mime: e.mime,
        status: L.VIEW[e.status] ?? "waiting",
        collectedAt: e.collectedAt,
        submittedAt: e.submittedAt ?? null,
        version: e.version ?? 1,
        altText: e.altText ?? null,
        contribution: e.contributionStatement ?? null,
        scan: (e as EvidenceDoc).scanVerdict ?? null,
        criteria: crit.map((k) => ({
          id: k.id,
          code: k.code ?? k.id,
          text: k.text,
          unitId: k.unitId,
        })),
        file: L.fileUrl(c, e),
        canAct: assigned && e.status === "submitted",
      };
    });
  const units = f.units.map((u) => ({
    id: u.id,
    code: u.code ?? null,
    title: u.title,
    criteria: f.criteria
      .filter((k) => k.unitId === u.id)
      .map((k) => {
        const list = byC.get(k.id) ?? [];
        const d = latest.get(k.id) ?? null;
        return {
          id: k.id,
          code: k.code ?? k.id,
          text: k.text,
          mandatory: k.mandatory !== false,
          state: L.criterionState(list),
          evidenceIds: list.filter((e) => L.LIVE.has(e.status)).map((e) => e.id),
          acceptedIds: list.filter((e) => e.status === "accepted").map((e) => e.id),
          decision: d
            ? {
                id: d.id,
                outcome: d.outcome,
                rationale: d.rationale ?? null,
                decidedAt: d.decidedAt,
                decidedBy: personName(c, d.decidedBy),
                revision: d.revision,
              }
            : null,
        };
      }),
  }));
  const crits = units.flatMap((u) => u.criteria);
  const feedback = f.feedback.map((x) => ({
    id: x.id,
    evidenceId: x.evidenceId ?? null,
    text: x.text,
    nextStep: x.nextStep,
    givenAt: x.givenAt,
    from: personName(c, x.from),
    acknowledged: !!x.acknowledgedAt,
    reply: x.learnerReply ?? null,
  }));
  return {
    portfolio: {
      id: p.id,
      state: p.state,
      submittedAt: p.submittedAt ?? null,
      dueAt: review?.dueAt ?? null,
      reviewId: review?.id ?? null,
      learner: {
        id: p.learnerId,
        name: person?.name ?? p.learnerId,
        registrationNo: person?.registrationNo ?? p.registrationNo ?? null,
      },
      assessor: { id: p.assessorId ?? null, name: personName(c, p.assessorId) },
      trainer: personName(c, p.trainerId),
    },
    canDecide: assigned,
    canReturn: assigned,
    outcomes: outcomes(c),
    returnReasons: RETURN_REASONS,
    rejectReasons: REJECT_REASONS,
    summary: {
      criteria: crits.length,
      decided: crits.filter((k) => k.decision).length,
      accepted: crits.filter((k) => k.state === "covered").length,
      waitingEvidence: evidence.filter((e) => e.status === "waiting").length,
    },
    units,
    evidence,
    feedback,
    decisions: decisions.map((d) => ({
      id: d.id,
      criterionId: d.criterionId ?? null,
      unitId: d.unitId ?? null,
      outcome: d.outcome,
      rationale: d.rationale ?? null,
      decidedAt: d.decidedAt,
      decidedBy: personName(c, d.decidedBy),
      revision: d.revision,
      status: d.status,
    })),
  };
}

/* ------------------------------------------------------------------ evidence actions */
type EvBody = {
  action?: "accept" | "return" | "reject";
  checks?: { valid?: boolean; sufficient?: boolean; authentic?: boolean; current?: boolean };
  criterionIds?: string[];
  comment?: string;
  reasonCode?: string;
  reason?: string;
  nextStep?: string;
  critical?: boolean;
};

export async function actOnEvidence(c: Ctx, evidenceId: string, b: EvBody) {
  const e = c.app.store.get<EvidenceDoc>(C.evidence, evidenceId);
  if (!e) throw notFound("evidence not found");
  const p = portfolioOf(c, e.portfolioId);
  assertAssigned(c, p);
  if (e.status !== "submitted")
    throw conflict(`this evidence is ${e.status}; only evidence waiting for review can be decided`);
  const at = c.app.rt.clock().toISOString();
  const give = (text: string, nextStep: string) =>
    svc(c, "POE-CONT-004", { op: "give", portfolioId: p.id, evidenceId: e.id, text, nextStep });
  if (b.action === "accept") {
    const q = b.checks ?? {};
    const mapped = b.criterionIds?.length ? b.criterionIds : (e.criterionIds ?? []);
    await svc(c, "POE-ASSR-009", {
      evidenceId: e.id,
      assessorId: c.actor.id,
      learnerId: e.learnerId,
      qualityChecks: {
        valid: !!q.valid,
        sufficient: !!q.sufficient,
        authentic: !!q.authentic,
        current: !!q.current,
      },
      mappedCriterionIds: mapped,
      comment: b.comment,
    });
    c.app.store.put(C.evidence, e.id, {
      ...e,
      status: "accepted",
      criterionIds: mapped,
      acceptedAt: at,
      acceptedBy: c.actor.id,
    } as EvidenceDoc);
    c.app.rt.audit({
      actor: c.actor.id,
      action: "evidence.accepted",
      entity: "evidence",
      entityId: e.id,
      data: { portfolioId: p.id, criteria: mapped },
    });
    return { status: "accepted" };
  }
  const text = (b.reason ?? "").trim();
  const next = (b.nextStep ?? "").trim();
  if (b.action === "return") {
    ensure(text.length >= 10, "write what needs to change, in at least 10 characters");
    ensure(next.length >= 5, "say what the learner should do next");
    const code = (RETURN_REASONS as readonly string[]).includes(b.reasonCode ?? "")
      ? b.reasonCode!
      : "other";
    const returnsSoFar = Math.max(0, (e.version ?? 1) - 1);
    const out = await svc(c, "POE-ASSR-010", {
      evidence: { id: e.id, status: "submitted", version: e.version ?? 1 },
      reasonCodes: [code],
      allowedReasonCodes: [...RETURN_REASONS],
      instruction: `${text} ${next}`,
      returnedOn: at,
      correctionWorkingDays: 5,
      returnsSoFar,
      maxReturns: 3,
    });
    if (!out.allowed) throw conflict(out.problems.join("; ") || "this evidence cannot be returned");
    await give(text, next);
    c.app.store.put(C.evidence, e.id, {
      ...e,
      status: "returned",
      returnedAt: at,
      returnedBy: c.actor.id,
      returnDueOn: out.dueOn,
    } as EvidenceDoc);
    c.app.rt.audit({
      actor: c.actor.id,
      action: "evidence.returned",
      entity: "evidence",
      entityId: e.id,
      data: { portfolioId: p.id, code },
    });
    return { status: "returned", dueOn: out.dueOn, escalated: !!out.escalateToCoordinator };
  }
  if (b.action === "reject") {
    ensure(
      text.length >= 10,
      "explain why this evidence cannot be used, in at least 10 characters",
    );
    const code = (REJECT_REASONS as readonly string[]).includes(b.reasonCode ?? "")
      ? b.reasonCode!
      : "other";
    const out = await svc(c, "POE-ASSR-011", {
      evidence: {
        id: e.id,
        status: "submitted",
        criticalToUnit: !!b.critical,
        learnerId: e.learnerId,
      },
      reasonCode: code,
      allowedReasonCodes: [...REJECT_REASONS],
      explanation: text,
      appealRightsNoticeGiven: true,
      rejectedAt: at,
    });
    if (!out.accepted)
      throw conflict(out.problems.join("; ") || "this evidence cannot be rejected");
    await give(text, next || "You may add new evidence or ask about an appeal.");
    c.app.store.put(C.evidence, e.id, {
      ...e,
      status: "rejected",
      rejectedAt: at,
      rejectedBy: c.actor.id,
      rejectCode: code,
    } as EvidenceDoc);
    c.app.rt.audit({
      actor: c.actor.id,
      action: "evidence.rejected",
      entity: "evidence",
      entityId: e.id,
      data: { portfolioId: p.id, code },
    });
    return { status: "rejected" };
  }
  throw conflict("choose accept, return or reject");
}

/* ------------------------------------------------------------------ decisions */
export async function recordDecision(
  c: Ctx,
  b: {
    portfolioId?: string;
    criterionId?: string;
    outcome?: string;
    rationale?: string;
    decisionId?: string;
    reason?: string;
  },
) {
  const p = portfolioOf(c, String(b.portfolioId ?? ""));
  assertAssigned(c, p);
  if (b.decisionId) {
    const r = await svc(c, "POE-AUD-008", {
      op: "correct",
      decisionId: b.decisionId,
      outcome: String(b.outcome ?? ""),
      rationale: String(b.rationale ?? ""),
      reason: String(b.reason ?? ""),
    });
    return { decisionId: r.decision?.id ?? null, corrected: true };
  }
  const f = L.loadFacts(c, p);
  const byC = L.evidenceByCriterion(f);
  const ev = (byC.get(String(b.criterionId)) ?? [])
    .filter((e) => e.status === "accepted")
    .map((e) => e.id);
  const r = await svc(c, "POE-AUD-008", {
    op: "record",
    portfolioId: p.id,
    criterionId: b.criterionId,
    outcome: String(b.outcome ?? ""),
    rationale: String(b.rationale ?? ""),
    evidenceIds: ev,
  });
  return { decisionId: r.decision?.id ?? null, corrected: false };
}

export async function returnPortfolio(c: Ctx, id: string, b: { reason?: string }) {
  const p = portfolioOf(c, id);
  assertAssigned(c, p);
  const reason = (b.reason ?? "").trim();
  ensure(reason.length >= 10, "say why you are returning the portfolio, in at least 10 characters");
  await svc(c, "POE-CORE-010", { portfolioId: p.id, to: "returned", reason });
  return { state: "returned" };
}

export async function giveFeedback(
  c: Ctx,
  id: string,
  b: { text?: string; nextStep?: string; evidenceId?: string; criterionId?: string },
) {
  const p = portfolioOf(c, id);
  assertLook(c, p);
  await svc(c, "POE-CONT-004", {
    op: "give",
    portfolioId: p.id,
    evidenceId: b.evidenceId,
    criterionId: b.criterionId,
    text: String(b.text ?? ""),
    nextStep: String(b.nextStep ?? ""),
  });
  return { saved: true };
}

/* ------------------------------------------------------------------ handover */
export interface Candidate {
  id: string;
  name: string;
  open: number;
  capacity: number;
  eligible: boolean;
  reason: string | null;
}
/** Assessors who could take a portfolio: active, an assessor role, in the programme, with room, not conflicted with the learner and not their trainer. */
export function candidatesFor(c: Ctx, p: PortfolioDoc): Candidate[] {
  const open = new Map<string, number>();
  for (const { doc: r } of c.app.store.list<ReviewDoc>(C.review, (x) => x.status === "open"))
    open.set(r.assessorId, (open.get(r.assessorId) ?? 0) + 1);
  return c.app.store
    .list<StaffDoc>(C.staff, (s) => s.roles.some((r) => ASSESSOR_ROLES.includes(r)))
    .map(({ doc: s }) => {
      const n = open.get(s.id) ?? 0;
      let reason: string | null = null;
      if (!s.active) reason = "inactive";
      else if (s.id === p.assessorId) reason = "current";
      else if (s.programmes?.length && !s.programmes.includes(p.programmeId)) reason = "programme";
      else if (
        s.conflictsWith?.includes(p.learnerId) ||
        s.id === p.trainerId ||
        s.id === p.learnerId
      )
        reason = "conflict";
      else if (n >= s.capacity) reason = "full";
      return { id: s.id, name: s.name, open: n, capacity: s.capacity, eligible: !reason, reason };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
export function handoverOptions(c: Ctx, portfolioId: string) {
  const p = portfolioOf(c, portfolioId);
  assertLook(c, p);
  return { candidates: candidatesFor(c, p) };
}

export function handOver(
  c: Ctx,
  b: { portfolioIds?: string[]; toAssessorId?: string; reason?: string },
) {
  const ids = [...new Set(b.portfolioIds ?? [])];
  ensure(ids.length > 0 && ids.length <= 50, "choose between 1 and 50 portfolios");
  const to = String(b.toAssessorId ?? "");
  const reason = (b.reason ?? "").trim();
  ensure(reason.length >= 10, "give a reason, in at least 10 characters");
  const done: string[] = [];
  const skipped: Array<{ portfolioId: string; why: string }> = [];
  for (const id of ids) {
    const p = c.app.store.get<PortfolioDoc>(C.portfolio, id);
    if (!p) {
      skipped.push({ portfolioId: id, why: "not_found" });
      continue;
    }
    if (!(isCoordinator(c.actor) || (isAssessor(c.actor) && p.assessorId === c.actor.id))) {
      skipped.push({ portfolioId: id, why: "not_yours" });
      continue;
    }
    if (p.state !== "under_review") {
      skipped.push({ portfolioId: id, why: "not_under_review" });
      continue;
    }
    const cand = candidatesFor(c, p).find((x) => x.id === to);
    if (!cand || !cand.eligible) {
      skipped.push({ portfolioId: id, why: cand?.reason ?? "unknown_assessor" });
      continue;
    }
    const at = c.app.rt.clock().toISOString();
    const old = c.app.store.list<ReviewDoc>(
      C.review,
      (r) => r.portfolioId === id && r.status === "open",
    )[0];
    const newId = `R-${id}-${c.app.store.nextSeq("review.seq")}`;
    c.app.store.transaction((tx) => {
      if (old) tx.put(C.review, old.id, { ...old.doc, status: "reassigned", completedAt: at });
      tx.put(C.review, newId, {
        id: newId,
        portfolioId: id,
        assessorId: to,
        assignedAt: at,
        dueAt: old?.doc.dueAt ?? new Date(Date.parse(at) + 5 * DAY_MS).toISOString(),
        status: "open",
        escalationLevel: 0,
      } satisfies ReviewDoc);
      tx.put(C.portfolio, id, { ...p, assessorId: to, lastActivityAt: at });
      queueNotification(
        tx,
        {
          to,
          channel: "inapp",
          template: "review.assigned",
          vars: { portfolioId: id, from: p.assessorId ?? "" },
          dedupeKey: `handover:${newId}`,
        },
        at,
      );
    });
    c.app.rt.audit({
      actor: c.actor.id,
      action: "review.handed_over",
      entity: "portfolio",
      entityId: id,
      data: { from: p.assessorId ?? null, to, reason },
    });
    done.push(id);
  }
  return { done, skipped };
}

export type { FeedbackDoc };
void C2;
