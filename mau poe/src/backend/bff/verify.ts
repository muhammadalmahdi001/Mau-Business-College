import { samplingParams, type SamplingRule } from "../platform/settings/consumers";
import { conflict, ensure, forbidden, notFound } from "../core/service";
import type { Actor } from "../core/types";
import { C } from "../runtime/collections";
import {
  DAY_MS,
  queueNotification,
  type CorrectiveActionDoc,
  type DecisionDoc,
  type PortfolioDoc,
  type ReviewDoc,
  type StaffDoc,
} from "../runtime/domain";
import * as L from "./learner";
import * as R from "./review";
import { PROGRAMMES, type ProgrammeDoc } from "./coordinator";

/* ------------------------------------------------------------------------------------------------
 * Internal verification workspace. A verifier draws a reproducible sample of decided portfolios
 * (POE-VER-005), checks each one independently of the assessor, records findings separately from the
 * outcome (VER-011/029), raises corrective actions with severity limits (VER-012/013), tracks them
 * (VER-014) and approves or returns the portfolio (VER-015). Nothing here changes the assessor's
 * decisions: the original record is never touched (VER-024).
 * ---------------------------------------------------------------------------------------------- */

export type Ctx = L.Ctx;
const VERIFIER_ROLES = ["internal_verifier", "external_verifier"];
export const isVerifier = (a: Actor) => a.roles.some((r) => VERIFIER_ROLES.includes(r));
const svc = (c: Ctx, code: string, input: unknown) =>
  c.app.rt.call(code, input, c.actor) as Promise<any>;
const nowIso = (c: Ctx) => c.app.rt.clock().toISOString();
const nowMs = (c: Ctx) => c.app.rt.clock().getTime();
const need = (c: Ctx) => {
  if (!isVerifier(c.actor)) throw forbidden("verifiers only");
};

export const VC = {
  plan: "bff.verify.plan",
  finding: "bff.verify.finding",
  verdict: "bff.verify.verdict",
} as const;
export const CATEGORIES = [
  "evidence_insufficient",
  "rationale_weak",
  "inconsistent_decision",
  "authenticity_concern",
  "record_missing",
  "other",
] as const;
export const SEVERITIES = ["minor", "major", "critical"] as const;
const SLA = { minor: 60, major: 30, critical: 7 } as const;

export interface PlanDoc {
  /** Versions of the sampling rule that set the rates (empty when none was in force). */ ruleVersionIds?: string[];
  id: string;
  at: string;
  by: string;
  seed: string;
  standardPct: number;
  newAssessorPct: number;
  minPerAssessor: number;
  newAssessorIds: string[];
  selected: string[];
  perAssessor: Array<{
    assessorId: string;
    population: number;
    target: number;
    selected: number;
    forcedHighRisk: number;
  }>;
  algorithm: string;
}
export interface FindingDoc {
  id: string;
  portfolioId: string;
  assessorId: string | null;
  programmeId: string;
  subjectKind: string;
  subjectId: string;
  category: string;
  severity: "minor" | "major" | "critical";
  description: string;
  evidenceRefs: string[];
  recordedBy: string;
  at: string;
  status: "open" | "closed";
}
export interface VerdictDoc {
  id: string;
  portfolioId: string;
  outcome: "approve" | "return";
  by: string;
  at: string;
  reason: string | null;
  planId: string | null;
}

const scopeProgrammes = (c: Ctx): string[] | null => {
  const s = c.app.store.get<StaffDoc>(C.staff, c.actor.id);
  return s?.programmes?.length ? s.programmes : null;
};
const personName = (c: Ctx, id?: string | null) => (id ? (L.nameOf(c, id) ?? id) : null);
const currentPlan = (c: Ctx) => c.app.store.get<PlanDoc>(VC.plan, "current") ?? null;
const verdictsFor = (c: Ctx, pid: string) =>
  c.app.store
    .list<VerdictDoc>(VC.verdict, (v) => v.portfolioId === pid)
    .map((x) => x.doc)
    .sort((a, b) => a.at.localeCompare(b.at));
const findingsFor = (c: Ctx, pid: string) =>
  c.app.store
    .list<FindingDoc>(VC.finding, (f) => f.portfolioId === pid)
    .map((x) => x.doc)
    .sort((a, b) => a.at.localeCompare(b.at));

/** Portfolios a verifier can sample: decided by an assessor (not by the verifier), in their programmes. */
function population(c: Ctx) {
  const ids = scopeProgrammes(c);
  const t = nowMs(c);
  const decisions = c.app.store
    .list<DecisionDoc>(C.decision, (d) => d.status !== "corrected")
    .map((x) => x.doc);
  const byPortfolio = new Map<string, DecisionDoc[]>();
  for (const d of decisions)
    byPortfolio.set(d.portfolioId, [...(byPortfolio.get(d.portfolioId) ?? []), d]);
  const out: Array<{ p: PortfolioDoc; decisions: DecisionDoc[]; risk: "low" | "medium" | "high" }> =
    [];
  for (const [pid, ds] of byPortfolio) {
    const p = c.app.store.get<PortfolioDoc>(C.portfolio, pid);
    if (!p || !p.assessorId || (ids && !ids.includes(p.programmeId))) continue;
    if (p.assessorId === c.actor.id || p.learnerId === c.actor.id) continue;
    const review = c.app.store.list<ReviewDoc>(
      C.review,
      (r) => r.portfolioId === pid && r.status === "open",
    )[0]?.doc;
    const high = ds.some((d) => d.revision > 1) || (!!review && Date.parse(review.dueAt) < t);
    const medium = (p.stateHistory ?? []).some((s) => s.to === "returned");
    out.push({ p, decisions: ds, risk: high ? "high" : medium ? "medium" : "low" });
  }
  return out.sort((a, b) => a.p.id.localeCompare(b.p.id));
}

/* ------------------------------------------------------------------ sampling */
/**
 * Sampling rates for a run. When the institution has an approved sampling rule, it is the floor for every programme in the
 * population and the strictest applicable rule wins, so a verifier cannot sample less than policy asks (see samplingParams).
 */
function ratesFor(
  c: Ctx,
  programmeIds: Array<string | undefined>,
  b: { standardPct?: number; newAssessorPct?: number; minPerAssessor?: number },
) {
  const scopes = [...new Set(programmeIds.map((x) => x ?? "*"))];
  const each = scopes.map((sc) =>
    samplingParams(c.app.settings.resolve<SamplingRule>("sampling_rule", sc), b),
  );
  const best = each.reduce<
    import("../platform/settings/consumers").SamplingParams & { ruleVersionIds: string[] }
  >(
    (m, x) => ({
      ...m,
      standardPct: Math.max(m.standardPct, x.standardPct),
      newAssessorPct: Math.max(m.newAssessorPct, x.newAssessorPct),
      minPerAssessor: Math.max(m.minPerAssessor, x.minPerAssessor),
      fromRule: m.fromRule || x.fromRule,
      notes: [...new Set([...m.notes, ...x.notes])],
      ruleVersionIds: [
        ...new Set([...m.ruleVersionIds, ...(x.ruleVersionId ? [x.ruleVersionId] : [])]),
      ],
    }),
    {
      ...each[0],
      ruleVersionIds: [] as string[],
    } as import("../platform/settings/consumers").SamplingParams & { ruleVersionIds: string[] },
  );
  return best;
}

export async function runSampling(
  c: Ctx,
  b: {
    seed?: string;
    standardPct?: number;
    newAssessorPct?: number;
    minPerAssessor?: number;
    newAssessorIds?: string[];
  },
) {
  need(c);
  const pop = population(c);
  ensure(pop.length > 0, "there are no decided portfolios to sample yet");
  const prior = currentPlan(c);
  const sampledBefore = new Set(prior?.selected ?? []);
  const seed = String(b.seed ?? "").trim() || `S-${nowIso(c).slice(0, 10)}-${c.actor.id}`;
  const rates = ratesFor(
    c,
    pop.map((x) => x.p.programmeId),
    b,
  );
  const input = {
    portfolios: pop.map((x) => ({
      id: x.p.id,
      assessorId: x.p.assessorId!,
      risk: x.risk,
      previouslySampledThisCycle: sampledBefore.has(x.p.id),
    })),
    standardPct: rates.standardPct,
    newAssessorPct: rates.newAssessorPct,
    newAssessorIds: b.newAssessorIds ?? [],
    minPerAssessor: rates.minPerAssessor,
    seed,
  };
  const r = await svc(c, "POE-VER-005", input);
  const id = `PLAN-${nowIso(c).replace(/\D/g, "").slice(0, 14)}`;
  const doc: PlanDoc = {
    ruleVersionIds: rates.ruleVersionIds,
    id,
    at: nowIso(c),
    by: c.actor.id,
    seed,
    standardPct: input.standardPct,
    newAssessorPct: input.newAssessorPct,
    minPerAssessor: input.minPerAssessor,
    newAssessorIds: input.newAssessorIds,
    selected: r.selected,
    perAssessor: r.perAssessor,
    algorithm: r.algorithm,
  };
  c.app.store.put(VC.plan, id, doc);
  c.app.store.put(VC.plan, "current", doc);
  c.app.rt.audit({
    actor: c.actor.id,
    action: "verify.sampled",
    entity: "verify.plan",
    entityId: id,
    data: { seed, selected: r.selected.length, population: pop.length },
  });
  return {
    planId: id,
    rates: {
      standardPct: rates.standardPct,
      newAssessorPct: rates.newAssessorPct,
      minPerAssessor: rates.minPerAssessor,
      fromRule: rates.fromRule,
      notes: rates.notes,
    },
    selected: r.selected.length,
    population: pop.length,
    perAssessor: r.perAssessor.map((a: any) => ({ ...a, name: personName(c, a.assessorId) })),
  };
}

/* ------------------------------------------------------------------ overview */
const stateOf = (c: Ctx, pid: string): "to_verify" | "verified" | "returned" => {
  const v = verdictsFor(c, pid).pop();
  return !v ? "to_verify" : v.outcome === "approve" ? "verified" : "returned";
};

export function verifierOverview(c: Ctx, query: URLSearchParams = new URLSearchParams()) {
  need(c);
  const plan = currentPlan(c);
  const pop = population(c);
  const popById = new Map(pop.map((x) => [x.p.id, x] as const));
  const t = nowMs(c);
  const q = (query.get("q") ?? "").trim().toLowerCase();
  const tab = query.get("tab") ?? "to_verify";
  const sample = (plan?.selected ?? [])
    .map((pid) => popById.get(pid))
    .filter(Boolean)
    .map((x) => {
      const p = x!.p;
      const fs = findingsFor(c, p.id);
      const state = stateOf(c, p.id);
      return {
        portfolioId: p.id,
        learner: { id: p.learnerId, name: personName(c, p.learnerId)! },
        assessor: { id: p.assessorId!, name: personName(c, p.assessorId) },
        decisions: x!.decisions.length,
        competent: x!.decisions.filter((d) => d.outcome === "competent").length,
        risk: x!.risk,
        state,
        openFindings: fs.filter((f) => f.status === "open").length,
        lastDecisionAt:
          x!.decisions
            .map((d) => d.decidedAt)
            .sort()
            .pop() ?? null,
      };
    });
  const counts = {
    to_verify: sample.filter((s) => s.state === "to_verify").length,
    verified: sample.filter((s) => s.state === "verified").length,
    returned: sample.filter((s) => s.state === "returned").length,
    all: sample.length,
  };
  let rows = tab === "all" ? sample : sample.filter((s) => s.state === tab);
  if (q)
    rows = rows.filter((r) =>
      `${r.learner.name} ${r.assessor.name ?? ""}`.toLowerCase().includes(q),
    );
  const allFindings = c.app.store.list<FindingDoc>(VC.finding).map((x) => x.doc);
  const actions = actionDocs(c, true);
  const open = actions.filter((a) => a.status === "open");
  const overdue = open.filter((a) => Date.parse(a.dueAt) < t).length;
  const byAssessor = new Map<
    string,
    {
      id: string;
      decisions: number;
      competent: number;
      population: number;
      sampled: number;
      findings: number;
      corrected: number;
    }
  >();
  for (const x of pop) {
    const a = byAssessor.get(x.p.assessorId!) ?? {
      id: x.p.assessorId!,
      decisions: 0,
      competent: 0,
      population: 0,
      sampled: 0,
      findings: 0,
      corrected: 0,
    };
    a.population++;
    a.decisions += x.decisions.length;
    a.competent += x.decisions.filter((d) => d.outcome === "competent").length;
    a.corrected += x.decisions.filter((d) => d.revision > 1).length;
    if (plan?.selected.includes(x.p.id)) a.sampled++;
    byAssessor.set(a.id, a);
  }
  for (const f of allFindings)
    if (f.assessorId && byAssessor.has(f.assessorId)) byAssessor.get(f.assessorId)!.findings++;
  return {
    plan: plan
      ? {
          id: plan.id,
          at: plan.at,
          seed: plan.seed,
          standardPct: plan.standardPct,
          newAssessorPct: plan.newAssessorPct,
          minPerAssessor: plan.minPerAssessor,
          algorithm: plan.algorithm,
          population: pop.length,
          selected: plan.selected.length,
        }
      : null,
    populationCount: pop.length,
    counts,
    rows,
    kpis: {
      toVerify: counts.to_verify,
      verified: counts.verified,
      returned: counts.returned,
      openFindings: allFindings.filter((f) => f.status === "open").length,
      actionsOpen: open.length,
      actionsOverdue: overdue,
    },
    assessors: [...byAssessor.values()]
      .map((a) => ({
        ...a,
        name: personName(c, a.id),
        competentPercent: a.decisions ? Math.round((a.competent / a.decisions) * 100) : 0,
      }))
      .sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "")),
    defaults: {
      standardPct: plan?.standardPct ?? 25,
      newAssessorPct: plan?.newAssessorPct ?? 50,
      minPerAssessor: plan?.minPerAssessor ?? 1,
    },
  };
}

export async function recurringIssues(c: Ctx) {
  need(c);
  const fs = c.app.store
    .list<FindingDoc>(VC.finding)
    .map((x) => x.doc)
    .filter((f) => f.assessorId);
  const r = (await svc(c, "POE-VER-026", {
    findings: fs.map((f) => ({
      assessorId: f.assessorId!,
      programmeId: f.programmeId,
      category: f.category,
      at: f.at,
    })),
    threshold: 2,
    windowDays: 90,
  })) as Array<{ assessorId: string; category: string; count: number; programmes: string[] }>;
  return { rows: r.map((x) => ({ ...x, name: personName(c, x.assessorId) })) };
}

/* ------------------------------------------------------------------ one sampled portfolio */
function assertSampled(c: Ctx, pid: string) {
  const p = c.app.store.get<PortfolioDoc>(C.portfolio, pid);
  if (!p) throw notFound("portfolio not found");
  if (
    !(currentPlan(c)?.selected ?? []).includes(pid) &&
    !findingsFor(c, pid).length &&
    !verdictsFor(c, pid).length
  )
    throw forbidden("this portfolio is not in your verification sample");
  return p;
}

export function verifyPortfolio(c: Ctx, pid: string) {
  need(c);
  const p = assertSampled(c, pid);
  const m = R.reviewPortfolio(c, pid, { bypass: true });
  const fs = findingsFor(c, pid);
  const acts = actionDocs(c, true).filter((a) => a.portfolioId === pid);
  const independent = p.assessorId !== c.actor.id && p.learnerId !== c.actor.id;
  const open = fs.filter((f) => f.status === "open");
  return {
    ...m,
    canDecide: false,
    canReturn: false,
    verification: {
      state: stateOf(c, pid),
      independent,
      canDecide: independent,
      categories: CATEGORIES,
      severities: SEVERITIES,
      slaDays: SLA,
      openFindings: open.length,
      criticalOpen: open.filter((f) => f.severity === "critical").length,
      findings: fs.map((f) => ({
        id: f.id,
        subjectKind: f.subjectKind,
        subjectId: f.subjectId,
        category: f.category,
        severity: f.severity,
        description: f.description,
        at: f.at,
        by: personName(c, f.recordedBy),
        status: f.status,
      })),
      actions: acts.map((a) => actionRow(c, a)),
      history: verdictsFor(c, pid).map((v) => ({
        id: v.id,
        outcome: v.outcome,
        reason: v.reason,
        at: v.at,
        by: personName(c, v.by),
      })),
      staff: staffChoices(c),
    },
  };
}

export async function recordFinding(
  c: Ctx,
  pid: string,
  b: {
    subjectKind?: string;
    subjectId?: string;
    category?: string;
    severity?: string;
    description?: string;
    evidenceRefs?: string[];
  },
) {
  need(c);
  const p = assertSampled(c, pid);
  ensure(
    p.assessorId !== c.actor.id && p.learnerId !== c.actor.id,
    "a verifier cannot verify their own assessment or learning",
  );
  ensure((CATEGORIES as readonly string[]).includes(String(b.category)), "choose a category");
  ensure(
    (SEVERITIES as readonly string[]).includes(String(b.severity)),
    "choose how serious it is",
  );
  const kind =
    (["portfolio", "evidence", "decision", "assessor"] as const).find((k) => k === b.subjectKind) ??
    "portfolio";
  const subjectId = String(b.subjectId || pid);
  const refs = (b.evidenceRefs?.length ? b.evidenceRefs : [subjectId]).map(String);
  const r = await svc(c, "POE-VER-011", {
    finding: {
      subjectKind: kind,
      subjectId,
      category: String(b.category),
      severity: b.severity,
      description: String(b.description ?? ""),
      evidenceRefs: refs,
    },
    verifierId: c.actor.id,
  });
  const base = r.record.id as string;
  let id = base;
  for (let n = 2; c.app.store.get(VC.finding, id); n++) id = `${base}-${n}`;
  const doc: FindingDoc = {
    id,
    portfolioId: pid,
    assessorId: p.assessorId ?? null,
    programmeId: p.programmeId,
    subjectKind: kind,
    subjectId,
    category: r.record.category,
    severity: r.record.severity,
    description: r.record.description,
    evidenceRefs: refs,
    recordedBy: c.actor.id,
    at: r.record.at,
    status: "open",
  };
  c.app.store.put(VC.finding, id, doc);
  c.app.rt.audit({
    actor: c.actor.id,
    action: "verify.finding",
    entity: "portfolio",
    entityId: pid,
    data: { id, severity: doc.severity, category: doc.category },
  });
  return { id };
}

export async function decide(c: Ctx, pid: string, b: { outcome?: string; reason?: string }) {
  need(c);
  const p = assertSampled(c, pid);
  const outcome = b.outcome === "approve" || b.outcome === "return" ? b.outcome : null;
  ensure(!!outcome, "choose approve or return");
  const open = findingsFor(c, pid).filter((f) => f.status === "open");
  const r = await svc(c, "POE-VER-015", {
    portfolio: { id: pid, assessorId: p.assessorId ?? "", learnerId: p.learnerId },
    outcome,
    findingsOpen: open.length,
    criticalFindingsOpen: open.filter((f) => f.severity === "critical").length,
    reason: b.reason,
  });
  const id = `VD-${pid}-${verdictsFor(c, pid).length + 1}`;
  c.app.store.put(VC.verdict, id, {
    id,
    portfolioId: pid,
    outcome,
    by: c.actor.id,
    at: r.decision.at,
    reason: b.reason?.trim() || null,
    planId: currentPlan(c)?.id ?? null,
  } satisfies VerdictDoc);
  c.app.rt.audit({
    actor: c.actor.id,
    action: outcome === "approve" ? "verify.approved" : "verify.returned",
    entity: "portfolio",
    entityId: pid,
    data: { reason: b.reason ?? null },
  });
  if (outcome === "return" && p.assessorId)
    queueNotification(
      c.app.store,
      {
        to: p.assessorId,
        channel: "inapp",
        template: "verification.returned",
        vars: { portfolioId: pid, reason: String(b.reason ?? "").slice(0, 200) },
        dedupeKey: `verify-return:${id}`,
      },
      nowIso(c),
    );
  return { id, outcome };
}

/* ------------------------------------------------------------------ corrective actions */
function staffChoices(c: Ctx) {
  return c.app.store
    .list<StaffDoc>(
      C.staff,
      (s) =>
        s.active &&
        s.id !== c.actor.id &&
        s.roles.some((r) =>
          ["internal_assessor", "rpl_assessor", "trainer", "programme_coordinator"].includes(r),
        ),
    )
    .map(({ doc: s }) => ({
      id: s.id,
      name: s.name,
      role: s.roles.find((r) =>
        ["internal_assessor", "rpl_assessor", "trainer", "programme_coordinator"].includes(r),
      )!,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
function actionDocs(c: Ctx, verifierView: boolean): CorrectiveActionDoc[] {
  return c.app.store
    .list<CorrectiveActionDoc>(C.correctiveAction, (a) =>
      verifierView
        ? !!a.findingId && (a.raisedBy === c.actor.id || isVerifier(c.actor))
        : a.ownerId === c.actor.id,
    )
    .map((x) => x.doc);
}
function actionRow(c: Ctx, a: CorrectiveActionDoc) {
  const f = a.findingId ? c.app.store.get<FindingDoc>(VC.finding, a.findingId) : null;
  const t = nowMs(c);
  const state = a.closedAt
    ? "closed"
    : a.status === "done"
      ? "done"
      : Date.parse(a.dueAt) < t
        ? "overdue"
        : "open";
  return {
    id: a.id,
    title: a.title,
    severity: a.severity,
    state,
    dueAt: a.dueAt,
    raisedAt: a.raisedAt,
    owner: { id: a.ownerId, name: personName(c, a.ownerId) },
    raisedBy: personName(c, a.raisedBy ?? null),
    portfolioId: a.portfolioId ?? null,
    learner: a.portfolioId
      ? personName(c, c.app.store.get<PortfolioDoc>(C.portfolio, a.portfolioId)?.learnerId)
      : null,
    finding: f ? { id: f.id, category: f.category, description: f.description } : null,
    doneNote: a.doneNote ?? null,
    closeNote: a.closeNote ?? null,
    daysOverdue: state === "overdue" ? Math.floor((t - Date.parse(a.dueAt)) / DAY_MS) : 0,
  };
}

export async function createAction(
  c: Ctx,
  b: { findingId?: string; description?: string; assigneeId?: string; dueOn?: string },
) {
  need(c);
  const f = c.app.store.get<FindingDoc>(VC.finding, String(b.findingId ?? ""));
  if (!f) throw notFound("finding not found");
  if (f.status !== "open") throw conflict("this finding is already closed");
  const staff = c.app.store.get<StaffDoc>(C.staff, String(b.assigneeId ?? ""));
  ensure(!!staff, "choose who is responsible");
  const today = nowIso(c);
  const r = await svc(c, "POE-VER-012", {
    finding: { id: f.id, severity: f.severity, text: f.description },
    action: {
      description: String(b.description ?? ""),
      assigneeId: staff!.id,
      dueOn: String(b.dueOn ?? "").slice(0, 10),
    },
    createdOn: today,
  });
  const role =
    staff!.roles.find((x) =>
      ["internal_assessor", "rpl_assessor", "trainer", "programme_coordinator"].includes(x),
    ) ?? staff!.roles[0];
  const chk = await svc(c, "POE-VER-013", {
    finding: { id: f.id, severity: f.severity, raisedOn: today },
    actions: [
      {
        id: "A",
        description: r.action.description,
        ownerId: staff!.id,
        ownerRole: role,
        dueOn: r.action.dueOn,
      },
    ],
    staff: c.app.store
      .list<StaffDoc>(C.staff)
      .map((x) => ({ id: x.doc.id, roles: x.doc.roles, active: x.doc.active })),
    slaDays: SLA,
  });
  ensure(chk.valid, chk.problems[0] ?? "this action cannot be assigned");
  let id = r.action.id as string;
  for (let n = 2; c.app.store.get(C.correctiveAction, id); n++) id = `${r.action.id}-${n}`;
  const doc: CorrectiveActionDoc = {
    id,
    title: r.action.description,
    ownerId: staff!.id,
    raisedAt: today,
    dueAt: new Date(`${r.action.dueOn}T23:59:59Z`).toISOString(),
    status: "open",
    severity: f.severity,
    findingId: f.id,
    portfolioId: f.portfolioId,
    raisedBy: c.actor.id,
  };
  c.app.store.put(C.correctiveAction, id, doc);
  queueNotification(
    c.app.store,
    {
      to: staff!.id,
      channel: "inapp",
      template: "action.assigned",
      vars: { title: doc.title.slice(0, 120), dueOn: r.action.dueOn },
      dedupeKey: `action:${id}`,
    },
    today,
  );
  c.app.rt.audit({
    actor: c.actor.id,
    action: "verify.action_created",
    entity: "corrective_action",
    entityId: id,
    data: { findingId: f.id, owner: staff!.id, dueOn: r.action.dueOn },
  });
  return { id };
}

export async function updateAction(c: Ctx, id: string, b: { status?: string; note?: string }) {
  const a = c.app.store.get<CorrectiveActionDoc>(C.correctiveAction, id);
  if (!a) throw notFound("action not found");
  const note = String(b.note ?? "").trim();
  if (b.status === "done") {
    if (a.ownerId !== c.actor.id && !isVerifier(c.actor))
      throw forbidden("only the person responsible can mark this done");
    if (a.status === "done") throw conflict("this action is already marked done");
    ensure(note.length >= 10, "say what was done (10+ characters)");
    c.app.store.put(C.correctiveAction, id, {
      ...a,
      status: "done",
      doneAt: nowIso(c),
      doneNote: note,
    });
    c.app.rt.audit({
      actor: c.actor.id,
      action: "action.done",
      entity: "corrective_action",
      entityId: id,
      data: {},
    });
    if (a.raisedBy)
      queueNotification(
        c.app.store,
        {
          to: a.raisedBy,
          channel: "inapp",
          template: "action.assigned",
          vars: { title: a.title.slice(0, 120), dueOn: a.dueAt.slice(0, 10) },
          dedupeKey: `action-done:${id}`,
        },
        nowIso(c),
      );
    return { id, state: "done" };
  }
  if (b.status === "closed") {
    need(c);
    if (a.status !== "done") throw conflict("the person responsible has not marked this done yet");
    if (a.closedAt) throw conflict("this action is already closed");
    ensure(note.length >= 10, "say how you checked it was fixed (10+ characters)");
    c.app.store.put(C.correctiveAction, id, {
      ...a,
      closedAt: nowIso(c),
      closedBy: c.actor.id,
      closeNote: note,
    });
    if (a.findingId) {
      const f = c.app.store.get<FindingDoc>(VC.finding, a.findingId);
      const others = actionDocs(c, true).filter(
        (x) => x.findingId === a.findingId && x.id !== id && !x.closedAt,
      );
      if (f && !others.length) c.app.store.put(VC.finding, f.id, { ...f, status: "closed" });
    }
    c.app.rt.audit({
      actor: c.actor.id,
      action: "verify.action_closed",
      entity: "corrective_action",
      entityId: id,
      data: {},
    });
    return { id, state: "closed" };
  }
  throw forbidden("choose done or closed");
}

/** Corrective actions: everything a verifier raised, or just the ones given to this person. */
export async function actionsList(c: Ctx, query: URLSearchParams = new URLSearchParams()) {
  const verifierView = isVerifier(c.actor);
  const mine = actionDocs(c, verifierView);
  const tab = query.get("tab") ?? "open";
  const rows = mine.map((a) => actionRow(c, a)).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  const input = {
    actions: mine.map((a) => ({
      id: a.id,
      assigneeId: a.ownerId,
      dueOn: a.dueAt.slice(0, 10),
      status: a.closedAt ? "verified_closed" : a.status === "done" ? "completed" : "open",
      severity: a.severity,
    })),
    asOf: nowIso(c),
  };
  /* The tracking rule is for verifiers and quality staff; people who own an action see the same figure computed from their own list. */
  const track = verifierView
    ? await svc(c, "POE-VER-014", input)
    : {
        completionPct: input.actions.length
          ? Math.round(
              (input.actions.filter((a) => a.status !== "open").length / input.actions.length) *
                1000,
            ) / 10
          : 100,
      };
  const counts = {
    open: rows.filter((r) => r.state === "open" || r.state === "overdue").length,
    overdue: rows.filter((r) => r.state === "overdue").length,
    done: rows.filter((r) => r.state === "done").length,
    closed: rows.filter((r) => r.state === "closed").length,
    all: rows.length,
  };
  const filtered =
    tab === "all"
      ? rows
      : tab === "open"
        ? rows.filter((r) => r.state === "open" || r.state === "overdue")
        : rows.filter((r) => r.state === tab);
  return {
    view: verifierView ? "verifier" : "owner",
    counts,
    completionPercent: track.completionPct,
    rows: filtered,
  };
}

export async function verificationReport(c: Ctx) {
  need(c);
  const o = verifierOverview(c, new URLSearchParams({ tab: "all" }));
  const prog = [...new Set(o.rows.map((r) => r.portfolioId))].length;
  const progName = c.app.store.list<ProgrammeDoc>(PROGRAMMES)[0]?.doc.name ?? null;
  return {
    generatedAt: nowIso(c),
    programme: progName,
    plan: o.plan,
    kpis: o.kpis,
    assessors: o.assessors,
    rows: o.rows,
    sampled: prog,
  };
}
