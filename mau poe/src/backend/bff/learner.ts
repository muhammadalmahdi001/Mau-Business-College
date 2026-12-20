import { templateStatus } from "../platform/settings/portfolio-template";
import { PoeError, conflict, forbidden, notFound } from "../core/service";
import type { Actor } from "../core/types";
import type { PoeApp } from "../runtime/app";
import { C, C2 } from "../runtime/collections";
import type {
  DecisionDoc,
  EvidenceDoc,
  OutboxDoc,
  PersonDoc,
  PortfolioDoc,
  StaffDoc,
} from "../runtime/domain";
import type { FeedbackDoc } from "../services/cont/POE-CONT-004";
import type { MapLink } from "../services/map/POE-MAP-014";

/* ------------------------------------------------------------------------------------------------
 * Learner read models and actions. Each function reads the store, calls the existing rule services
 * (readiness, declarations, snapshot, lifecycle, feedback) and returns ONE shape per screen, so the
 * client never joins records or derives status. Wording is never built here: the client turns
 * { kind, params } into plain words (English or Kiswahili).
 * ---------------------------------------------------------------------------------------------- */

export type CriterionDoc = {
  id: string;
  unitId: string;
  code?: string;
  text: string;
  mandatory?: boolean;
};
export type UnitDoc = { id: string; code?: string; title: string; programmeId?: string };
export type TaskDoc = {
  id: string;
  title: string;
  unitId: string;
  criterionIds?: string[];
  kind: "practical" | "knowledge";
  dueOn?: string;
  retired?: boolean;
};
export type ProgressDoc = { id: string; portfolioId: string; taskId: string; status: string };

export type CriterionState = "covered" | "waiting" | "missing";
export type EvidenceView =
  | "waiting"
  | "accepted"
  | "returned"
  | "draft"
  | "withdrawn"
  | "superseded"
  | "rejected"
  | "expired";

export const LIVE = new Set(["submitted", "accepted", "staged"]);
export const KIND = (mime: string): "image" | "video" | "audio" | "document" =>
  mime.startsWith("image/")
    ? "image"
    : mime.startsWith("video/")
      ? "video"
      : mime.startsWith("audio/")
        ? "audio"
        : "document";
export const VIEW: Record<string, EvidenceView> = {
  submitted: "waiting",
  staged: "waiting",
  accepted: "accepted",
  returned: "returned",
  draft: "draft",
  withdrawn: "withdrawn",
  superseded: "superseded",
  rejected: "rejected",
  expired: "expired",
};

export interface Ctx {
  app: PoeApp;
  actor: Actor;
}
const now = (c: Ctx) => c.app.rt.clock();

export function myPortfolio(c: Ctx): PortfolioDoc {
  const mine = c.app.store
    .list<PortfolioDoc>(C.portfolio, (p) => p.learnerId === c.actor.id)
    .map((x) => x.doc);
  const open = mine
    .filter((p) => !["archived", "withdrawn"].includes(p.state))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const p = open[0] ?? mine[0];
  if (!p) throw notFound("no portfolio for this learner");
  return p;
}
export const nameOf = (c: Ctx, id?: string): string | null => {
  if (!id) return null;
  const s = c.app.store.get<StaffDoc>(C.staff, id) ?? c.app.store.get<PersonDoc>(C.person, id);
  return s?.name ?? null;
};
const firstName = (n: string | null) => (n ?? "").split(" ")[0] || null;

export function loadFacts(c: Ctx, p: PortfolioDoc) {
  const units = c.app.store
    .list<UnitDoc>(C2.units, (u) => p.unitIds.includes(u.id))
    .map((x) => x.doc)
    .sort((a, b) => (a.code ?? a.id).localeCompare(b.code ?? b.id, undefined, { numeric: true }));
  const criteria = c.app.store
    .list<CriterionDoc>(C2.criteria, (k) => p.unitIds.includes(k.unitId))
    .map((x) => x.doc)
    .sort((a, b) => (a.code ?? a.id).localeCompare(b.code ?? b.id, undefined, { numeric: true }));
  const evidence = c.app.store
    .list<EvidenceDoc>(C.evidence, (e) => e.portfolioId === p.id)
    .map((x) => x.doc);
  const links = c.app.store
    .list<MapLink>(C2.mapping, (l) => l.portfolioId === p.id)
    .map((x) => x.doc);
  const feedback = c.app.store
    .list<FeedbackDoc>(C2.feedback, (f) => f.portfolioId === p.id && !f.withdrawnAt)
    .map((x) => x.doc)
    .sort((a, b) => b.givenAt.localeCompare(a.givenAt));
  return { units, criteria, evidence, links, feedback };
}
export type Facts = ReturnType<typeof loadFacts>;

/** Which evidence counts for which criterion: the evidence's own criterion list plus any mapping links. */
export function evidenceByCriterion(f: Facts): Map<string, EvidenceDoc[]> {
  const m = new Map<string, EvidenceDoc[]>();
  const byId = new Map(f.evidence.map((e) => [e.id, e]));
  const add = (cid: string, e: EvidenceDoc) => {
    const l = m.get(cid) ?? [];
    if (!l.includes(e)) l.push(e);
    m.set(cid, l);
  };
  for (const e of f.evidence) for (const cid of e.criterionIds ?? []) add(cid, e);
  for (const l of f.links) {
    const e = byId.get(l.evidenceId);
    if (e) add(l.criterionId, e);
  }
  return m;
}
export function criterionState(list: EvidenceDoc[] | undefined): CriterionState {
  const live = (list ?? []).filter((e) => LIVE.has(e.status));
  if (live.some((e) => e.status === "accepted")) return "covered";
  return live.length ? "waiting" : "missing";
}

export function unitProgress(f: Facts) {
  const by = evidenceByCriterion(f);
  return f.units.map((u) => {
    const crit = f.criteria.filter((k) => k.unitId === u.id);
    const states = crit.map((k) => ({ k, s: criterionState(by.get(k.id)) }));
    const covered = states.filter((x) => x.s === "covered").length;
    const waiting = states.filter((x) => x.s === "waiting").length;
    return {
      id: u.id,
      code: u.code ?? u.id,
      title: u.title,
      total: crit.length,
      covered,
      waiting,
      missing: crit.length - covered - waiting,
      pct: crit.length ? Math.round((covered / crit.length) * 100) : 0,
      criteria: states.map(({ k, s }) => ({
        id: k.id,
        code: k.code ?? k.id,
        text: k.text,
        required: k.mandatory !== false,
        status: s,
      })),
    };
  });
}

export function declarationSigned(c: Ctx, p: PortfolioDoc): { signedAt: string } | null {
  const d = c.app.store.get<{ signedAt: string; signedBy: string }>("poe.declaration", p.id);
  return d && d.signedBy === p.learnerId ? { signedAt: d.signedAt } : null;
}
const returnedReason = (f: Facts, e: EvidenceDoc) =>
  f.feedback.find((x) => x.evidenceId === e.id)?.text ?? null;

/* ------------------------------------------------------------------ files */
export function fileUrl(c: Ctx, e: EvidenceDoc): string | null {
  const fileId = (e as any).fileId as string | undefined;
  if (!fileId || !/^[a-f0-9]{64}$/.test(fileId)) return null;
  const secret = Buffer.from(c.app.signingKey).toString("hex");
  const t = c.app.rt.services["POE-SEC-013"].execute(
    { op: "sign", secret, evidenceId: fileId, versionNo: e.version ?? 1, ttlSec: 600 } as never,
    { actor: c.actor, now: c.app.rt.clock, rt: c.app.rt },
  ) as any;
  return `/api/poe/files/${fileId}?token=${encodeURIComponent(t.token)}`;
}

function evidenceView(c: Ctx, f: Facts, e: EvidenceDoc, withFile = false) {
  const by = f.criteria.filter(
    (k) =>
      (e.criterionIds ?? []).includes(k.id) ||
      f.links.some((l) => l.evidenceId === e.id && l.criterionId === k.id),
  );
  const view = VIEW[e.status] ?? "draft";
  return {
    id: e.id,
    title: e.title,
    kind: KIND(e.mime),
    mime: e.mime,
    sizeBytes: e.sizeBytes,
    status: view,
    collectedAt: e.collectedAt,
    submittedAt: e.submittedAt ?? null,
    altText: e.altText ?? null,
    simulated: !!e.simulated,
    source: e.source,
    criteria: by.map((k) => ({ id: k.id, code: k.code ?? k.id, text: k.text, unitId: k.unitId })),
    returnReason: view === "returned" ? returnedReason(f, e) : null,
    canWithdraw: ["submitted", "returned"].includes(e.status),
    canFix: e.status === "returned",
    contribution: e.contributionStatement ?? null,
    file: withFile ? fileUrl(c, e) : null,
    thumb: !withFile && KIND(e.mime) === "image" ? fileUrl(c, e) : null,
    qualityWarning: (e as any).qualityWarning ?? null,
  };
}

/* ------------------------------------------------------------------ home */
export function readiness(c: Ctx, p: PortfolioDoc, f: Facts) {
  const prog = unitProgress(f);
  const missing = prog.flatMap((u) =>
    u.criteria
      .filter((k) => k.required && k.status === "missing")
      .map((k) => ({ ...k, unitId: u.id, unitCode: u.code, unitTitle: u.title })),
  );
  const decl = declarationSigned(c, p);
  const returned = f.evidence.filter((e) => e.status === "returned");
  const stateOk = ["active", "returned"].includes(p.state);
  const blockers: Array<{
    kind: "missing_evidence" | "declaration" | "returned_evidence" | "state" | "template_section";
    params: Record<string, unknown>;
  }> = [];
  if (missing.length)
    blockers.push({
      kind: "missing_evidence",
      params: {
        count: missing.length,
        criteria: missing.map((m) => ({
          id: m.id,
          code: m.code,
          text: m.text,
          unitCode: m.unitCode,
        })),
      },
    });
  if (!decl) blockers.push({ kind: "declaration", params: {} });
  if (returned.length)
    blockers.push({
      kind: "returned_evidence",
      params: {
        count: returned.length,
        items: returned.map((e) => ({ id: e.id, title: e.title })),
      },
    });
  if (!stateOk) blockers.push({ kind: "state", params: { state: p.state } });
  // Sections the programme's portfolio template requires (nothing is added when no template applies to this portfolio).
  for (const b of templateStatus(c.app.rt, p, f.evidence, f.links as any, !!decl).blockers)
    blockers.push(b);
  return {
    ready: blockers.length === 0,
    blockers,
    missing,
    declarationSignedAt: decl?.signedAt ?? null,
    state: p.state,
  };
}

export function home(c: Ctx) {
  const p = myPortfolio(c);
  const f = loadFacts(c, p);
  const units = unitProgress(f);
  const r = readiness(c, p, f);
  const tNow = now(c).toISOString();
  const person = c.app.store.get<PersonDoc>(C.person, c.actor.id);
  const total = units.reduce((n, u) => n + u.total, 0);
  const covered = units.reduce((n, u) => n + u.covered, 0);
  const focus =
    units.filter((u) => u.missing > 0).sort((a, b) => b.pct - a.pct)[0] ?? units[0] ?? null;
  const next: Array<{ id: string; kind: string; params: Record<string, unknown>; route: string }> =
    [];
  for (const e of f.evidence.filter((x) => x.status === "returned"))
    next.push({
      id: `fix:${e.id}`,
      kind: "fix_evidence",
      params: {
        evidenceId: e.id,
        title: e.title,
        reason: returnedReason(f, e),
        criteria: e.criterionIds,
      },
      route: `/evidence/new?fix=${e.id}`,
    });
  for (const fb of f.feedback.filter((x) => !x.acknowledgedAt)) {
    const ev = f.evidence.find((e) => e.id === fb.evidenceId);
    next.push({
      id: `fb:${fb.id}`,
      kind: "read_feedback",
      params: {
        from: firstName(nameOf(c, fb.from)) ?? null,
        about: ev?.title ?? null,
        givenAt: fb.givenAt,
      },
      route: `/feedback#${fb.id}`,
    });
  }
  const firstMissing =
    (focus ? focus.criteria : []).find((k) => k.required && k.status === "missing") ?? r.missing[0];
  if (firstMissing)
    next.push({
      id: `add:${firstMissing.id}`,
      kind: "add_evidence",
      params: {
        criterionId: firstMissing.id,
        code: firstMissing.code,
        text: firstMissing.text,
        unitCode: (firstMissing as any).unitCode ?? focus?.code,
      },
      route: `/evidence/new?criterion=${firstMissing.id}`,
    });
  if (!r.declarationSignedAt)
    next.push({
      id: "declaration",
      kind: "sign_declaration",
      params: {},
      route: "/portfolio/submit",
    });
  if (r.ready) next.push({ id: "submit", kind: "submit", params: {}, route: "/portfolio/submit" });
  const activity = [
    ...f.evidence
      .filter((e) => e.submittedAt)
      .map((e) => ({
        at: e.submittedAt!,
        kind: e.status === "accepted" ? "evidence_accepted" : "evidence_added",
        params: { title: e.title },
      })),
    ...f.feedback.map((x) => ({
      at: x.givenAt,
      kind: "feedback_given",
      params: {
        from: firstName(nameOf(c, x.from)),
        about: f.evidence.find((e) => e.id === x.evidenceId)?.title ?? null,
      },
    })),
    ...(p.stateHistory ?? [])
      .filter((s) => ["submitted", "returned", "verified"].includes(s.to))
      .map((s) => ({ at: s.at, kind: `portfolio_${s.to}`, params: {} })),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 6);
  return {
    asOf: tNow,
    name: person?.name ?? c.actor.id,
    firstName: firstName(person?.name ?? null),
    portfolio: { id: p.id, state: p.state, targetDate: p.dueAt ?? null },
    headline: {
      totalCriteria: total,
      coveredCriteria: covered,
      overallPct: total ? Math.round((covered / total) * 100) : 0,
      focusUnit: focus
        ? {
            id: focus.id,
            code: focus.code,
            title: focus.title,
            pct: focus.pct,
            missing: focus.missing,
          }
        : null,
      ready: r.ready,
    },
    units: units.map(({ criteria: _c, ...u }) => u),
    next: next.slice(0, 3),
    moreNext: Math.max(0, next.length - 3),
    returned: f.evidence
      .filter((e) => e.status === "returned")
      .map((e) => ({ id: e.id, title: e.title, reason: returnedReason(f, e) })),
    feedbackUnread: f.feedback.filter((x) => !x.acknowledgedAt).length,
    activity,
    provisional: true,
  };
}

/* ------------------------------------------------------------------ portfolio, progress, feedback */
export function portfolioView(c: Ctx, query: URLSearchParams) {
  const p = myPortfolio(c);
  const f = loadFacts(c, p);
  const by = evidenceByCriterion(f);
  const statusFilter = query.get("status");
  const q = (query.get("q") ?? "").trim().toLowerCase();
  const unit = query.get("unit");
  let items = f.evidence
    .filter((e) => !["superseded"].includes(e.status))
    .map((e) => evidenceView(c, f, e));
  if (statusFilter) items = items.filter((e) => e.status === statusFilter);
  if (q)
    items = items.filter((e) =>
      `${e.title} ${e.criteria.map((k) => k.code).join(" ")}`.toLowerCase().includes(q),
    );
  if (unit) items = items.filter((e) => e.criteria.some((k) => k.unitId === unit));
  items.sort((a, b) =>
    (b.submittedAt ?? b.collectedAt).localeCompare(a.submittedAt ?? a.collectedAt),
  );
  const counts = {
    all: f.evidence.length,
    waiting: 0,
    accepted: 0,
    returned: 0,
    draft: 0,
  } as Record<string, number>;
  for (const e of f.evidence) {
    const v = VIEW[e.status];
    if (v && v in counts) counts[v]++;
  }
  return {
    portfolio: { id: p.id, state: p.state },
    counts,
    items,
    units: unitProgress(f).map((u) => ({ id: u.id, code: u.code, title: u.title })),
    coverageByCriterion: Object.fromEntries(
      f.criteria.map((k) => [k.id, criterionState(by.get(k.id))]),
    ),
  };
}

export function evidenceDetail(c: Ctx, id: string) {
  const p = myPortfolio(c);
  const f = loadFacts(c, p);
  const e = f.evidence.find((x) => x.id === id);
  if (!e) throw notFound("evidence not found");
  const history = f.feedback
    .filter((x) => x.evidenceId === id)
    .map((x) => ({
      id: x.id,
      from: nameOf(c, x.from),
      at: x.givenAt,
      text: x.text,
      nextStep: x.nextStep,
      acknowledged: !!x.acknowledgedAt,
      reply: x.learnerReply ?? null,
    }));
  const supersedes = f.evidence.find((x) => (x as any).supersedes === id)?.id ?? null;
  const reflection = c.app.store.get<any>(C2.reflections, `${p.id}:${id}:context`) ?? null;
  const canTag =
    ["draft", "submitted", "returned", "accepted", "staged"].includes(e.status) &&
    ["draft", "active", "returned"].includes(p.state);
  return {
    ...evidenceView(c, f, e, true),
    history,
    replacedBy: supersedes,
    canTag,
    reflection: reflection ? { text: reflection.text ?? null } : null,
  };
}

export function progress(c: Ctx) {
  const p = myPortfolio(c);
  const f = loadFacts(c, p);
  const units = unitProgress(f);
  const today = now(c).toISOString().slice(0, 10);
  const prog = new Map(
    c.app.store
      .list<ProgressDoc>(C2.taskProgress, (x) => x.portfolioId === p.id)
      .map((x) => [x.doc.taskId, x.doc]),
  );
  const tasks = c.app.store
    .list<TaskDoc>(
      C2.tasks,
      (t) => t.kind === "practical" && !t.retired && p.unitIds.includes(t.unitId),
    )
    .map((x) => x.doc);
  const outstanding = tasks
    .filter((t) => !["assessed", "waived"].includes(prog.get(t.id)?.status ?? ""))
    .map((t) => ({
      id: t.id,
      title: t.title,
      unitId: t.unitId,
      dueOn: t.dueOn ?? null,
      overdue: !!t.dueOn && t.dueOn < today,
      status: prog.get(t.id)?.status ?? "not_started",
    }))
    .sort(
      (a, b) =>
        Number(b.overdue) - Number(a.overdue) || (a.dueOn ?? "9").localeCompare(b.dueOn ?? "9"),
    );
  // Weekly coverage against a straight-line plan, from POE-CONT-002, when the portfolio has a due date.
  let trend: any = null;
  if (p.dueAt) {
    try {
      trend = c.app.rt.services["POE-CONT-002"].execute(
        {
          portfolioId: p.id,
          startDate: p.createdAt.slice(0, 10),
          dueDate: p.dueAt.slice(0, 10),
        } as never,
        { actor: c.actor, now: c.app.rt.clock, rt: c.app.rt },
      );
    } catch {
      trend = null;
    }
  }
  const total = units.reduce((n, u) => n + u.total, 0);
  const covered = units.reduce((n, u) => n + u.covered, 0);
  const waiting = units.reduce((n, u) => n + u.waiting, 0);
  return {
    portfolio: { id: p.id, state: p.state, targetDate: p.dueAt ?? null },
    totals: {
      criteria: total,
      covered,
      waiting,
      missing: total - covered - waiting,
      pct: total ? Math.round((covered / total) * 100) : 0,
    },
    units,
    outstandingTasks: outstanding,
    trend: trend
      ? {
          status: trend.status,
          currentPct: trend.currentPct,
          criteriaBehind: trend.criteriaBehind,
          projectedFullCoverage: trend.projectedFullCoverage,
          weeks: trend.weeks.map((w: any) => ({
            week: w.week,
            weekStart: w.weekStart,
            actual: w.coveragePct,
            expected: w.expectedPct,
          })),
        }
      : null,
    provisional: true,
  };
}

export function feedbackAndResults(c: Ctx) {
  const p = myPortfolio(c);
  const f = loadFacts(c, p);
  const feedback = f.feedback.map((x) => {
    const ev = f.evidence.find((e) => e.id === x.evidenceId);
    const cr = f.criteria.find((k) => k.id === x.criterionId);
    return {
      id: x.id,
      from: nameOf(c, x.from),
      at: x.givenAt,
      text: x.text,
      nextStep: x.nextStep,
      evidence: ev ? { id: ev.id, title: ev.title } : null,
      criterion: cr ? { id: cr.id, code: cr.code ?? cr.id, text: cr.text } : null,
      acknowledged: !!x.acknowledgedAt,
      reply: x.learnerReply ?? null,
      acknowledgedAt: x.acknowledgedAt ?? null,
    };
  });
  const returned = f.evidence
    .filter((e) => e.status === "returned")
    .map((e) => ({ ...evidenceView(c, f, e) }));
  const decisions = c.app.store
    .list<DecisionDoc>(C.decision, (d) => d.portfolioId === p.id && d.status !== "corrected")
    .map((x) => x.doc)
    .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt))
    .map((d) => {
      const cr = f.criteria.find((k) => k.id === d.criterionId);
      const un = f.units.find((u) => u.id === (d.unitId ?? cr?.unitId));
      return {
        id: d.id,
        outcome: d.outcome,
        decidedAt: d.decidedAt,
        by: nameOf(c, d.decidedBy),
        rationale: d.rationale ?? null,
        criterion: cr ? { id: cr.id, code: cr.code ?? cr.id, text: cr.text } : null,
        unit: un ? { id: un.id, code: un.code ?? un.id, title: un.title } : null,
        official: p.state === "verified" && d.status === "final",
      };
    });
  return {
    portfolio: { id: p.id, state: p.state },
    feedback,
    returned,
    decisions,
    unread: feedback.filter((x) => !x.acknowledged).length,
    provisional: !(p.state === "verified"),
  };
}

/** For the criteria picker on the Add evidence screen: every criterion with its unit and current state. */
export function criteriaPicker(c: Ctx) {
  const p = myPortfolio(c);
  const f = loadFacts(c, p);
  return {
    portfolioId: p.id,
    units: unitProgress(f).map((u) => ({
      id: u.id,
      code: u.code,
      title: u.title,
      criteria: u.criteria,
    })),
  };
}

/* ------------------------------------------------------------------ notifications */
export interface NoticeState {
  allReadAt?: string;
  readIds?: string[];
}
export function notifications(c: Ctx) {
  const p = (() => {
    try {
      return myPortfolio(c);
    } catch {
      return null;
    }
  })();
  const items: Array<{
    id: string;
    at: string;
    kind: string;
    params: Record<string, unknown>;
    route: string;
  }> = [];
  if (p) {
    const f = loadFacts(c, p);
    for (const x of f.feedback)
      items.push({
        id: `fb:${x.id}`,
        at: x.givenAt,
        kind: "feedback_given",
        params: {
          from: firstName(nameOf(c, x.from)),
          about: f.evidence.find((e) => e.id === x.evidenceId)?.title ?? null,
        },
        route: `/feedback#${x.id}`,
      });
    for (const d of c.app.store
      .list<DecisionDoc>(C.decision, (x) => x.portfolioId === p.id && x.status !== "corrected")
      .map((x) => x.doc))
      items.push({
        id: `dec:${d.id}`,
        at: d.decidedAt,
        kind: "decision_recorded",
        params: {},
        route: "/feedback#results",
      });
    for (const s of p.stateHistory ?? [])
      if (s.to === "returned" || s.to === "verified")
        items.push({
          id: `st:${p.id}:${s.at}`,
          at: s.at,
          kind: `portfolio_${s.to}`,
          params: {},
          route: "/portfolio",
        });
    for (const e of f.evidence.filter((x) => x.status === "returned"))
      items.push({
        id: `ret:${e.id}`,
        at: e.submittedAt ?? e.collectedAt,
        kind: "evidence_returned",
        params: { title: e.title },
        route: `/evidence/new?fix=${e.id}`,
      });
  }
  for (const o of c.app.store
    .list<OutboxDoc>(
      C.outbox,
      (x) =>
        x.to === c.actor.id &&
        [
          "evidence.expiring",
          "evidence.expired",
          "portfolio.ready",
          "nudge.learner",
          "review.assigned",
          "action.assigned",
          "verification.returned",
        ].includes(x.template),
    )
    .map((x) => x.doc)) {
    if (o.template === "review.assigned") {
      const rp = c.app.store.get<PortfolioDoc>(C.portfolio, o.vars.portfolioId ?? "");
      items.push({
        id: `ob:${o.id}`,
        at: o.createdAt,
        kind: "review_assigned",
        params: { learner: rp ? nameOf(c, rp.learnerId) : null },
        route: rp ? `/review/${rp.id}` : "/",
      });
      continue;
    }
    if (o.template === "verification.returned") {
      items.push({
        id: `ob:${o.id}`,
        at: o.createdAt,
        kind: "verification_returned",
        params: {
          learner: nameOf(
            c,
            c.app.store.get<PortfolioDoc>(C.portfolio, o.vars.portfolioId ?? "")?.learnerId,
          ),
        },
        route: `/review/${o.vars.portfolioId}`,
      });
      continue;
    }
    items.push({
      id: `ob:${o.id}`,
      at: o.createdAt,
      kind: o.template.replace(".", "_"),
      params: { ...o.vars },
      route: o.template.startsWith("evidence")
        ? "/portfolio"
        : o.template === "action.assigned"
          ? "/actions"
          : "/",
    });
  }
  const st = c.app.store.get<NoticeState>("bff.notice_state", c.actor.id) ?? {};
  const read = new Set(st.readIds ?? []);
  const out = items
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 60)
    .map((n) => ({ ...n, unread: !read.has(n.id) && (!st.allReadAt || n.at > st.allReadAt) }));
  return { items: out, unread: out.filter((n) => n.unread).length };
}
export function markNotificationsRead(c: Ctx, body: { ids?: string[]; all?: boolean }) {
  const st = c.app.store.get<NoticeState>("bff.notice_state", c.actor.id) ?? {};
  if (body.all)
    c.app.store.put("bff.notice_state", c.actor.id, {
      allReadAt: now(c).toISOString(),
      readIds: [],
    });
  else
    c.app.store.put("bff.notice_state", c.actor.id, {
      ...st,
      readIds: Array.from(new Set([...(st.readIds ?? []), ...(body.ids ?? [])])).slice(-300),
    });
  return notifications(c);
}

/* ------------------------------------------------------------------ profile and search */
export function profile(c: Ctx) {
  const person =
    c.app.store.get<PersonDoc>(C.person, c.actor.id) ??
    c.app.store.get<StaffDoc>(C.staff, c.actor.id);
  const programmes = (c.app.store.get<Record<string, string>>(C.config, "programmes") ??
    {}) as Record<string, string>;
  let p: PortfolioDoc | null = null;
  try {
    p = myPortfolio(c);
  } catch {
    /* staff have none */
  }
  return {
    id: c.actor.id,
    name: person?.name ?? c.actor.id,
    email: (person as any)?.email ?? null,
    phone: (person as any)?.phone ?? null,
    registrationNo: (person as PersonDoc | undefined)?.registrationNo ?? null,
    programme: p ? { id: p.programmeId, name: programmes[p.programmeId] ?? null } : null,
    portfolio: p
      ? { id: p.id, state: p.state, createdAt: p.createdAt, targetDate: p.dueAt ?? null }
      : null,
    assessor: p ? nameOf(c, p.assessorId) : null,
    trainer: p ? nameOf(c, p.trainerId) : null,
    roles: c.actor.roles,
  };
}

export function search(c: Ctx, q: string) {
  const needle = q.trim().toLowerCase();
  if (needle.length < 2) return { results: [] };
  let p: PortfolioDoc;
  try {
    p = myPortfolio(c);
  } catch {
    return { results: [] };
  }
  const f = loadFacts(c, p);
  const out: Array<{
    kind: string;
    id: string;
    title: string;
    subtitle: string | null;
    route: string;
  }> = [];
  for (const e of f.evidence)
    if (e.title.toLowerCase().includes(needle))
      out.push({
        kind: "evidence",
        id: e.id,
        title: e.title,
        subtitle: VIEW[e.status] ?? null,
        route: `/portfolio?open=${e.id}`,
      });
  for (const k of f.criteria)
    if (`${k.code ?? ""} ${k.text}`.toLowerCase().includes(needle))
      out.push({
        kind: "criterion",
        id: k.id,
        title: `${k.code ?? ""} ${k.text}`.trim(),
        subtitle: f.units.find((u) => u.id === k.unitId)?.title ?? null,
        route: `/progress#${k.id}`,
      });
  for (const x of f.feedback)
    if (x.text.toLowerCase().includes(needle))
      out.push({
        kind: "feedback",
        id: x.id,
        title: x.text.slice(0, 90),
        subtitle: nameOf(c, x.from),
        route: `/feedback#${x.id}`,
      });
  return { results: out.slice(0, 20) };
}

/* ------------------------------------------------------------------ actions */
const svc = (c: Ctx, code: string, input: unknown) =>
  c.app.rt.call(code, input, c.actor) as Promise<any>;

export async function signDeclaration(c: Ctx, body: { ownWork?: boolean; statement?: string }) {
  const p = myPortfolio(c);
  await svc(c, "POE-SUB-005", {
    op: "sign",
    portfolioId: p.id,
    ownWork: body.ownWork === true,
    statement: body.statement,
  });
  return { signedAt: declarationSigned(c, p)?.signedAt ?? null };
}
export function checklist(c: Ctx) {
  const p = myPortfolio(c);
  const f = loadFacts(c, p);
  return {
    portfolioId: p.id,
    ...readiness(c, p, f),
    units: unitProgress(f).map(({ criteria: _c, ...u }) => u),
    evidenceCount: f.evidence.filter((e) => LIVE.has(e.status)).length,
  };
}

export async function submitPortfolio(c: Ctx) {
  const p = myPortfolio(c);
  const f = loadFacts(c, p);
  const r = readiness(c, p, f);
  if (!r.ready)
    throw conflict(`portfolio is not ready to submit: ${r.blockers.map((b) => b.kind).join(", ")}`);
  await svc(c, "POE-AUTO-010", { portfolioId: p.id, debounceSec: 0 });
  const prev = c.app.store.list<{ portfolioId: string; versionNo: number }>(
    "bff.receipts",
    (x) => x.portfolioId === p.id,
  ).length;
  const items = f.evidence
    .filter((e) => LIVE.has(e.status))
    .map((e, i) => ({
      evidenceId: e.id,
      folioRef: `E${String(i + 1).padStart(3, "0")}`,
      sha256: e.sha256,
      status: e.status,
      criterionIds: e.criterionIds ?? [],
      version: e.version ?? 1,
    }));
  const snap = await svc(c, "POE-SUB-007", {
    portfolioId: p.id,
    previousVersionNo: prev,
    items,
    declarationKeys: ["own_work"],
  });
  const t = await svc(c, "POE-CORE-010", {
    portfolioId: p.id,
    to: "submitted",
    reason: "Submitted by the learner",
  });
  const receipt = {
    id: `RC-${p.id}-${snap.snapshot.versionNo}`,
    portfolioId: p.id,
    versionNo: snap.snapshot.versionNo,
    takenAt: snap.snapshot.takenAt,
    itemCount: snap.snapshot.items.length,
    contentSha256: snap.snapshot.contentSha256,
    snapshot: snap.snapshot,
  };
  c.app.store.put("bff.receipts", receipt.id, receipt);
  return {
    state: t.to,
    receipt: {
      id: receipt.id,
      versionNo: receipt.versionNo,
      takenAt: receipt.takenAt,
      itemCount: receipt.itemCount,
      contentSha256: receipt.contentSha256,
    },
  };
}
export function receipts(c: Ctx) {
  const p = myPortfolio(c);
  return {
    receipts: c.app.store
      .list<any>("bff.receipts", (x) => x.portfolioId === p.id)
      .map((x) => ({
        id: x.doc.id,
        versionNo: x.doc.versionNo,
        takenAt: x.doc.takenAt,
        itemCount: x.doc.itemCount,
        contentSha256: x.doc.contentSha256,
      }))
      .sort((a, b) => b.versionNo - a.versionNo),
  };
}

export async function acknowledgeFeedback(c: Ctx, id: string, body: { reply?: string }) {
  await svc(c, "POE-CONT-004", { op: "acknowledge", id, reply: body.reply });
  return feedbackAndResults(c);
}

function ownEvidence(c: Ctx, id: string): EvidenceDoc {
  const e = c.app.store.get<EvidenceDoc>(C.evidence, id);
  if (!e) throw notFound("evidence not found");
  if (e.learnerId !== c.actor.id) throw forbidden("not your evidence");
  return e;
}
export async function withdrawEvidence(c: Ctx, id: string, body: { reason?: string }) {
  const e = ownEvidence(c, id);
  const reviewing =
    c.app.store.list<any>(C.review, (r) => r.portfolioId === e.portfolioId && r.status === "open")
      .length > 0 &&
    e.status === "submitted" &&
    false;
  const out = await svc(c, "POE-EVID-042", {
    evidence: {
      status: e.status,
      submittedAt: e.submittedAt,
      resubmissions: (e as any).resubmissions ?? 0,
    },
    action: "withdraw",
    reason: body.reason ?? "",
    underReview: reviewing,
  });
  c.app.store.put(C.evidence, e.id, { ...e, status: out.status, version: (e.version ?? 1) + 1 });
  c.app.rt.audit({
    actor: c.actor.id,
    action: "evidence.withdrawn",
    entity: "evidence",
    entityId: e.id,
    data: { reason: body.reason },
  });
  c.app.rt.bus.publish(
    "evidence.withdrawn",
    { evidenceId: e.id, portfolioId: e.portfolioId, learnerId: e.learnerId },
    { actor: c.actor.id, entity: { kind: "evidence", id: e.id } },
  );
  await svc(c, "POE-AUTO-010", { portfolioId: e.portfolioId, debounceSec: 0 });
  return { status: VIEW[out.status] };
}
/** The learner has added a better photo for returned evidence: the old item steps aside and the new one carries its criteria. */
export async function replaceEvidence(c: Ctx, newId: string, body: { replaces?: string }) {
  const old = ownEvidence(c, String(body.replaces ?? ""));
  const nu = ownEvidence(c, newId);
  if (old.status !== "returned") throw conflict("only returned evidence can be replaced");
  if (old.portfolioId !== nu.portfolioId)
    throw forbidden("evidence belongs to a different portfolio");
  const criterionIds = Array.from(
    new Set([...(nu.criterionIds ?? []), ...(old.criterionIds ?? [])]),
  );
  c.app.store.transaction((tx) => {
    tx.put(C.evidence, nu.id, {
      ...nu,
      criterionIds,
      supersedes: old.id,
      version: (nu.version ?? 1) + 1,
    } as any);
    tx.put(C.evidence, old.id, { ...old, status: "superseded", version: (old.version ?? 1) + 1 });
  });
  c.app.rt.audit({
    actor: c.actor.id,
    action: "evidence.superseded",
    entity: "evidence",
    entityId: old.id,
    data: { by: nu.id },
  });
  await svc(c, "POE-AUTO-010", { portfolioId: old.portfolioId, debounceSec: 0 });
  return { replaced: old.id, by: nu.id };
}
/** Sets the criteria an evidence item counts towards. `criterionIds` are added; `removeIds` are taken off. Repeats are harmless. A criterion that a final decision already relies on cannot be removed. */
export async function tagEvidence(
  c: Ctx,
  id: string,
  body: { criterionIds?: string[]; removeIds?: string[] },
) {
  const e = ownEvidence(c, id);
  const p = myPortfolio(c);
  if (!["draft", "submitted", "returned", "accepted", "staged"].includes(e.status))
    throw conflict("this evidence can no longer be changed");
  if (!["draft", "active", "returned"].includes(p.state))
    throw conflict("the portfolio is with your assessor, so criteria cannot be changed now");
  const valid = new Set(
    c.app.store
      .list<CriterionDoc>(C2.criteria, (k) => p.unitIds.includes(k.unitId))
      .map((x) => x.id),
  );
  const add = Array.from(new Set((body.criterionIds ?? []).filter((x) => valid.has(x))));
  const remove = Array.from(
    new Set((body.removeIds ?? []).filter((x) => valid.has(x) && !add.includes(x))),
  );
  const links = new Set(
    c.app.store
      .list<MapLink>(C2.mapping, (l) => l.evidenceId === e.id)
      .map((x) => x.doc.criterionId),
  );
  for (const cid of add) {
    if (links.has(cid)) continue;
    await svc(c, "POE-MAP-014", {
      op: "link",
      portfolioId: p.id,
      evidenceId: e.id,
      criterionId: cid,
      strength: "supporting",
    });
  }
  for (const cid of remove) {
    const final =
      c.app.store.list<DecisionDoc>(
        C.decision,
        (d) => d.portfolioId === p.id && d.criterionId === cid && d.status === "final",
      ).length > 0;
    if (final)
      throw conflict(
        "an assessment decision already relies on this criterion, so it cannot be removed",
      );
    if (links.has(cid))
      await svc(c, "POE-MAP-014", {
        op: "unlink",
        evidenceId: e.id,
        criterionId: cid,
        reason: "Changed by the learner",
      });
    else {
      const cur = c.app.store.get<EvidenceDoc>(C.evidence, e.id)!;
      c.app.store.put(C.evidence, e.id, {
        ...cur,
        criterionIds: (cur.criterionIds ?? []).filter((x) => x !== cid),
      });
    }
  }
  if (add.length || remove.length)
    c.app.rt.audit({
      actor: c.actor.id,
      action: "evidence.criteria_changed",
      entity: "evidence",
      entityId: e.id,
      data: { add, remove },
    });
  await svc(c, "POE-AUTO-010", { portfolioId: p.id, debounceSec: 0 });
  return evidenceDetail(c, id);
}

/* ------------------------------------------------------------------ portfolio overview */
const NEXT_STEP = (
  p: PortfolioDoc,
  r: ReturnType<typeof readiness>,
  returned: number,
  waiting: number,
): string => {
  if (p.state === "verified") return "verified";
  if (["submitted", "under_review", "in_review", "verification"].includes(p.state))
    return "wait_review";
  if (returned) return "fix_returned";
  if (r.missing.length) return "add_evidence";
  if (!r.declarationSignedAt) return "sign_declaration";
  if (r.ready) return "submit";
  void waiting;
  return "review_status";
};

/** One screen for the Portfolio button: where the portfolio stands, what each unit and criterion has, what blocks submission, receipts and results. */
export function portfolioOverview(c: Ctx) {
  const hasOne =
    c.app.store.list<PortfolioDoc>(C.portfolio, (x) => x.learnerId === c.actor.id).length > 0;
  if (!hasOne) return { portfolio: null as null };
  const p = myPortfolio(c);
  const f = loadFacts(c, p);
  const by = evidenceByCriterion(f);
  const r = readiness(c, p, f);
  const programmes = (c.app.store.get<Record<string, string>>(C.config, "programmes") ??
    {}) as Record<string, string>;
  const units = unitProgress(f).map((u) => ({
    ...u,
    criteria: u.criteria.map((k) => ({
      ...k,
      evidence: (by.get(k.id) ?? [])
        .filter((e) => LIVE.has(e.status) || e.status === "returned")
        .map((e) => ({ id: e.id, title: e.title, status: VIEW[e.status] ?? "draft" })),
    })),
  }));
  const totals = units.reduce(
    (a, u) => ({
      criteria: a.criteria + u.total,
      covered: a.covered + u.covered,
      waiting: a.waiting + u.waiting,
      missing: a.missing + u.missing,
    }),
    { criteria: 0, covered: 0, waiting: 0, missing: 0 },
  );
  const counts: Record<string, number> = {
    all: f.evidence.length,
    waiting: 0,
    accepted: 0,
    returned: 0,
    draft: 0,
  };
  for (const e of f.evidence) {
    const v = VIEW[e.status];
    if (v && v in counts) counts[v]++;
  }
  const decisions = c.app.store
    .list<DecisionDoc>(C.decision, (d) => d.portfolioId === p.id && d.status !== "corrected")
    .map((x) => x.doc);
  const outcomes: Record<string, number> = {};
  for (const d of decisions) outcomes[d.outcome] = (outcomes[d.outcome] ?? 0) + 1;
  const history = (p.stateHistory ?? [])
    .map((h) => ({
      at: h.at,
      from: h.from,
      to: h.to,
      by: (nameOf(c, h.by) ?? "").split(" ")[0] || null,
    }))
    .sort((a, b) => b.at.localeCompare(a.at));
  const unread = f.feedback.filter((x) => !x.acknowledgedAt).length;
  return {
    portfolio: {
      id: p.id,
      state: p.state,
      createdAt: p.createdAt,
      targetDate: p.dueAt ?? null,
      submittedAt: p.submittedAt ?? null,
      programme: programmes[p.programmeId] ?? null,
      assessor: nameOf(c, p.assessorId),
      trainer: nameOf(c, p.trainerId),
      official: p.state === "verified",
    },
    totals: {
      ...totals,
      pct: totals.criteria ? Math.round((totals.covered / totals.criteria) * 100) : 0,
    },
    counts,
    units,
    readiness: { ready: r.ready, blockers: r.blockers, declarationSignedAt: r.declarationSignedAt },
    next: NEXT_STEP(p, r, counts.returned, counts.waiting),
    canAddEvidence: ["draft", "active", "returned"].includes(p.state),
    canSubmit: r.ready,
    history,
    receipts: receipts(c).receipts,
    results: { total: decisions.length, outcomes, official: p.state === "verified" },
    unreadFeedback: unread,
    provisional: p.state !== "verified",
  };
}
export { PoeError };

/* ------------------------------------------------------------------ uploads (wrap the resumable-upload service; the client never names a service) */
export async function uploadStart(
  c: Ctx,
  b: { id: string; filename: string; mime: string; totalBytes: number },
) {
  const p = myPortfolio(c);
  const r = await svc(c, "POE-ACC-009", {
    op: "start",
    id: b.id,
    portfolioId: p.id,
    filename: b.filename,
    mime: b.mime,
    totalBytes: b.totalBytes,
  });
  return {
    id: r.sessionId,
    resumed: !!r.resumed,
    missing: r.missing as Array<{ from: number; to: number }>,
    chunkSize: r.chunkSize as number,
  };
}
export async function uploadStatus(c: Ctx, id: string) {
  const r = await svc(c, "POE-ACC-009", { op: "status", sessionId: id });
  return {
    status: r.status,
    receivedBytes: r.receivedBytes,
    totalBytes: r.totalBytes,
    missing: r.missing,
  };
}
export async function uploadFinish(c: Ctx, id: string, b: { sha256?: string }) {
  const r = await svc(c, "POE-ACC-009", { op: "finish", sessionId: id, expectSha256: b.sha256 });
  return { complete: !!r.complete, sha256: r.sha256 };
}
export async function uploadCommit(
  c: Ctx,
  id: string,
  b: {
    title?: string;
    criterionIds?: string[];
    altText?: string;
    contribution?: string;
    collectedAt?: string;
    replaces?: string;
    reflection?: string;
  },
) {
  const p = myPortfolio(c);
  const valid = new Set(
    c.app.store
      .list<CriterionDoc>(C2.criteria, (k) => p.unitIds.includes(k.unitId))
      .map((x) => x.id),
  );
  const criterionIds = (b.criterionIds ?? []).filter((x) => valid.has(x));
  let r: any;
  try {
    r = await svc(c, "POE-ACC-009", {
      op: "commit",
      sessionId: id,
      title: (b.title ?? "").trim() || "Untitled evidence",
      criterionIds,
      altText: b.altText,
      contributionStatement: b.contribution,
      individual: true,
      source: "learner",
      collectedAt: b.collectedAt,
    });
  } catch (e: any) {
    if (e instanceof PoeError && (e.status === 400 || e.status === 422))
      return { ok: false as const, problems: [{ code: "invalid", message: String(e.message) }] };
    throw e;
  }
  if (!r.evidenceId)
    return {
      ok: false as const,
      problems: (r.problems ?? []).map((x: any) => ({
        code: String(x?.code ?? "problem"),
        message: String(x?.message ?? x),
      })),
    };
  if (b.replaces) await replaceEvidence(c, r.evidenceId, { replaces: b.replaces });
  if (b.reflection && b.reflection.trim()) {
    try {
      await svc(c, "POE-REF-001", {
        op: "save",
        portfolioId: p.id,
        evidenceId: r.evidenceId,
        text: b.reflection.trim(),
      });
    } catch {
      /* reflection is optional */
    }
  }
  await svc(c, "POE-AUTO-010", { portfolioId: p.id, debounceSec: 0 });
  return {
    ok: true as const,
    evidenceId: r.evidenceId as string,
    duplicate: !!r.duplicate,
    warning: r.qualityWarning ?? null,
    status: VIEW[r.status ?? "submitted"] ?? "waiting",
  };
}
