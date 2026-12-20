import { conflict, forbidden, invalid } from "../../core/service";
import { C } from "../../runtime/collections";
import type { DecisionDoc, PortfolioDoc } from "../../runtime/domain";
import { clock, daysBetween, isoDay, requireRole, type Ctx } from "../dash-kit";
import {
  APPEAL_GROUNDS,
  APPEAL_WINDOW_DAYS,
  F4B,
  calc,
  need,
  nextId,
  str,
  svc,
  type AppealDoc,
} from "./store";

/* ------------------------------------------------------------------------------------------------
 * Appeals. Learners can ask for an adverse, final decision to be looked at again. Eligibility comes
 * from POE-APPEAL-001 and the grounds from POE-APPEAL-002. A reviewer who is not the original assessor
 * decides. The original decision is never changed: the appeal sits beside it.
 * ---------------------------------------------------------------------------------------------- */

const OPEN: AppealDoc["status"][] = ["filed", "acknowledged", "under_review"];

const portfolioOf = (c: Ctx): PortfolioDoc | null =>
  c.app.store
    .list<PortfolioDoc>(
      C.portfolio,
      (p) => p.learnerId === c.actor.id && !["archived", "withdrawn"].includes(p.state),
    )
    .map((x) => x.doc)[0] ?? null;

export const appealsOf = (c: Ctx, learnerId = c.actor.id): AppealDoc[] =>
  c.app.store
    .list<AppealDoc>(F4B.appeal, (a) => a.learnerId === learnerId)
    .map((x) => x.doc)
    .sort((a, b) => b.filedAt.localeCompare(a.filedAt));

const labelOf = (c: Ctx, d: DecisionDoc) => {
  const cr = d.criterionId
    ? c.app.store.get<{ code: string; text: string }>("curriculum.criteria", d.criterionId)
    : null;
  return { code: cr?.code ?? null, text: cr?.text ?? null };
};

/** Decisions the learner could appeal today, each with the reasons if not. */
export async function appealable(c: Ctx) {
  requireRole(c, "student");
  const p = portfolioOf(c);
  if (!p) return { items: [], windowDays: APPEAL_WINDOW_DAYS, grounds: APPEAL_GROUNDS };
  const today = isoDay(clock(c));
  const all = c.app.store
    .list<DecisionDoc>(C.decision, (d) => d.portfolioId === p.id)
    .map((x) => x.doc);
  const latest = new Map<string, DecisionDoc>();
  for (const d of all.sort((a, b) => a.revision - b.revision))
    latest.set(d.criterionId ?? d.unitId ?? d.id, d);
  const filed = new Set(
    appealsOf(c)
      .filter((a) => a.status !== "withdrawn")
      .map((a) => a.decisionId),
  );
  const items = [];
  for (const d of latest.values()) {
    const adverse = d.outcome === "not_yet_competent";
    const check = await calc(c, "POE-APPEAL-001", {
      learnerId: c.actor.id,
      decision: {
        id: d.id,
        learnerId: c.actor.id,
        status: d.status,
        outcomeNotifiedAt: d.decidedAt,
        adverse,
      },
      grounds: ["procedural_irregularity"],
      allowedGrounds: [...APPEAL_GROUNDS],
      windowDays: APPEAL_WINDOW_DAYS,
      priorAppealsOnDecision: filed.has(d.id) ? 1 : 0,
      informalResolutionTried: true,
      requireInformalFirst: false,
      asOf: today,
    }).catch(() => null);
    if (!check || !adverse) continue;
    items.push({
      decisionId: d.id,
      ...labelOf(c, d),
      outcome: d.outcome,
      decidedAt: d.decidedAt,
      rationale: d.rationale ?? null,
      eligible: check.eligible,
      reasons: check.reasons,
      deadline: check.deadline,
      daysLeft: check.daysLeft,
    });
  }
  return { items, windowDays: APPEAL_WINDOW_DAYS, grounds: APPEAL_GROUNDS };
}

export async function fileAppeal(c: Ctx, body: any) {
  requireRole(c, "student");
  const p = need(portfolioOf(c), "Your portfolio");
  const decision = need(
    c.app.store.get<DecisionDoc>(C.decision, String(body?.decisionId ?? "")),
    "That decision",
  );
  if (decision.portfolioId !== p.id) throw forbidden("that decision is not on your portfolio");
  const grounds: Array<{ code: string; statement: string }> = Array.isArray(body?.grounds)
    ? body.grounds.map((g: any) => ({
        code: String(g?.code ?? ""),
        statement: String(g?.statement ?? "").trim(),
      }))
    : [];
  const shape = await calc(c, "POE-APPEAL-002", {
    grounds,
    decisionId: decision.id,
    learnerId: c.actor.id,
  });
  if (!shape.valid) throw invalid(`Your grounds need fixing: ${shape.problems.join("; ")}`);
  const informalTried = body?.informalTried === true;
  const today = isoDay(clock(c));
  const prior = appealsOf(c).filter(
    (a) => a.decisionId === decision.id && a.status !== "withdrawn",
  ).length;
  const check = await svc(c, "POE-APPEAL-001", {
    learnerId: c.actor.id,
    decision: {
      id: decision.id,
      learnerId: c.actor.id,
      status: decision.status,
      outcomeNotifiedAt: decision.decidedAt,
      adverse: decision.outcome === "not_yet_competent",
    },
    grounds: grounds.map((g) => g.code),
    allowedGrounds: [...APPEAL_GROUNDS],
    windowDays: APPEAL_WINDOW_DAYS,
    priorAppealsOnDecision: prior,
    informalResolutionTried: informalTried,
    requireInformalFirst: false,
    asOf: today,
  });
  if (!check.eligible)
    throw conflict(`This decision cannot be appealed: ${check.reasons.join("; ")}`);
  const id = nextId(c, "AP");
  const at = clock(c).toISOString();
  const doc: AppealDoc = {
    id,
    learnerId: c.actor.id,
    decisionId: decision.id,
    criterionId: decision.criterionId,
    grounds,
    informalTried,
    status: "filed",
    filedAt: at,
    deadline: check.deadline,
    events: [{ at, kind: "filed", by: c.actor.id }],
  };
  c.app.store.put(F4B.appeal, id, doc);
  c.app.rt.audit({ actor: c.actor.id, action: "appeal.file", entity: "appeal", entityId: id });
  return { id };
}

const view = (c: Ctx, a: AppealDoc) => {
  const d = c.app.store.get<DecisionDoc>(C.decision, a.decisionId);
  const cr = d ? labelOf(c, d) : { code: null, text: null };
  return {
    id: a.id,
    status: a.status,
    open: OPEN.includes(a.status),
    filedAt: a.filedAt,
    deadline: a.deadline,
    grounds: a.grounds,
    criterion: cr,
    original: d
      ? { outcome: d.outcome, decidedAt: d.decidedAt, rationale: d.rationale ?? null }
      : null,
    events: a.events,
    outcomeNote: a.outcomeNote ?? null,
    decidedAt: a.decidedAt ?? null,
    daysOpen: daysBetween(a.filedAt, a.decidedAt ?? isoDay(clock(c))),
  };
};

export function listAppeals(c: Ctx) {
  requireRole(c, "student");
  const rows = appealsOf(c).map((a) => view(c, a));
  return { items: rows, openCount: rows.filter((r) => r.open).length, total: rows.length };
}

export function appealDetail(c: Ctx, id: string) {
  requireRole(c, "student");
  const a = need(c.app.store.get<AppealDoc>(F4B.appeal, id), "That appeal");
  if (a.learnerId !== c.actor.id) throw forbidden("that appeal belongs to someone else");
  return view(c, a);
}

export function withdrawAppeal(c: Ctx, id: string) {
  requireRole(c, "student");
  const a = need(c.app.store.get<AppealDoc>(F4B.appeal, id), "That appeal");
  if (a.learnerId !== c.actor.id) throw forbidden("that appeal belongs to someone else");
  if (!OPEN.includes(a.status)) throw conflict("This appeal has already been decided or withdrawn");
  const at = clock(c).toISOString();
  c.app.store.put(F4B.appeal, id, {
    ...a,
    status: "withdrawn",
    decidedAt: at,
    events: [...a.events, { at, kind: "withdrawn", by: c.actor.id }],
  });
  c.app.rt.audit({ actor: c.actor.id, action: "appeal.withdraw", entity: "appeal", entityId: id });
  return { ok: true };
}

/* ---------------------------------------------------------------- reviewer and coordinator side */

const isReviewer = (c: Ctx) =>
  c.actor.roles.some((r) =>
    ["programme_coordinator", "centre_manager", "internal_verifier", "qa_officer"].includes(r),
  );

export function appealQueue(c: Ctx) {
  if (!isReviewer(c)) throw forbidden("this screen is for appeal reviewers");
  const rows = c.app.store
    .list<AppealDoc>(F4B.appeal)
    .map((x) => x.doc)
    .sort((a, b) => a.filedAt.localeCompare(b.filedAt));
  const today = isoDay(clock(c));
  const items = rows.map((a) => {
    const d = c.app.store.get<DecisionDoc>(C.decision, a.decisionId);
    return {
      id: a.id,
      status: a.status,
      filedAt: a.filedAt,
      daysOpen: daysBetween(a.filedAt, a.decidedAt ?? today),
      originalAssessorId: d?.decidedBy ?? null,
      reviewerId: a.reviewerId ?? null,
      grounds: a.grounds.map((g) => g.code),
      conflicted: d?.decidedBy === c.actor.id,
    };
  });
  return {
    items,
    open: items.filter((i) => OPEN.includes(i.status)).length,
    decided: items.filter((i) => ["upheld", "not_upheld"].includes(i.status)).length,
  };
}

export async function decideAppeal(c: Ctx, id: string, body: any) {
  if (!isReviewer(c)) throw forbidden("only an appeal reviewer can decide");
  const a = need(c.app.store.get<AppealDoc>(F4B.appeal, id), "That appeal");
  if (!OPEN.includes(a.status)) throw conflict("This appeal has already been decided");
  const d = c.app.store.get<DecisionDoc>(C.decision, a.decisionId);
  if (d?.decidedBy === c.actor.id)
    throw forbidden("you made the original decision, so someone else must review it");
  const outcome =
    body?.outcome === "upheld" ? "upheld" : body?.outcome === "not_upheld" ? "not_upheld" : null;
  if (!outcome) throw invalid("Choose whether the appeal is upheld or not");
  const note = str(body?.note, "The reasons for the outcome", 20, 2000);
  const at = clock(c).toISOString();
  c.app.store.put(F4B.appeal, id, {
    ...a,
    status: outcome,
    reviewerId: c.actor.id,
    outcomeNote: note,
    decidedAt: at,
    events: [...a.events, { at, kind: outcome, by: c.actor.id, note }],
  });
  c.app.rt.audit({
    actor: c.actor.id,
    action: "appeal.decide",
    entity: "appeal",
    entityId: id,
    data: { outcome },
  });
  return { status: outcome };
}

export function takeAppeal(c: Ctx, id: string) {
  if (!isReviewer(c)) throw forbidden("only an appeal reviewer can take an appeal");
  const a = need(c.app.store.get<AppealDoc>(F4B.appeal, id), "That appeal");
  const d = c.app.store.get<DecisionDoc>(C.decision, a.decisionId);
  if (d?.decidedBy === c.actor.id)
    throw forbidden("you made the original decision, so someone else must review it");
  if (!OPEN.includes(a.status)) throw conflict("This appeal has already been decided");
  const at = clock(c).toISOString();
  c.app.store.put(F4B.appeal, id, {
    ...a,
    status: "under_review",
    reviewerId: c.actor.id,
    events: [...a.events, { at, kind: "taken", by: c.actor.id }],
  });
  return { status: "under_review" };
}
