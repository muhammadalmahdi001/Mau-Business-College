import { C, C2 } from "../../runtime/collections";
import type { DecisionDoc, EvidenceDoc, PortfolioDoc } from "../../runtime/domain";
import type { FeedbackDoc } from "../../services/cont/POE-CONT-004";
import { addDays, clock, isoDay, requireRole, type Ctx } from "../dash-kit";
import * as L from "../learner";

/* ------------------------------------------------------------------------------------------------
 * The learner's facts, loaded once per request, and the unified activity feed derived from them.
 * Every learner dashboard reads from here so the dashboard, the calendar, the timeline and the
 * achievements always agree about what happened and when.
 * ---------------------------------------------------------------------------------------------- */

export interface LearnerWorld {
  c: Ctx;
  portfolio: PortfolioDoc;
  facts: L.Facts;
  units: ReturnType<typeof L.unitProgress>;
  decisions: DecisionDoc[];
  receipts: Array<{ id: string; versionNo: number; takenAt: string; itemCount: number }>;
  tasks: L.TaskDoc[];
  taskStatus: Map<string, string>;
  today: string;
  nowIso: string;
}

export type EventKind =
  | "evidence_added"
  | "evidence_returned"
  | "evidence_withdrawn"
  | "feedback_given"
  | "feedback_acknowledged"
  | "decision_recorded"
  | "portfolio_state"
  | "receipt_issued";

export interface LearnerEvent {
  id: string;
  at: string;
  day: string;
  kind: EventKind;
  params: Record<string, unknown>;
  route: string | null;
}

export const EVENT_KINDS: EventKind[] = [
  "evidence_added",
  "evidence_returned",
  "evidence_withdrawn",
  "feedback_given",
  "feedback_acknowledged",
  "decision_recorded",
  "portfolio_state",
  "receipt_issued",
];

/** Loads everything a learner dashboard needs. Throws the usual "learners only" error for other roles. */
export function loadWorld(c: Ctx): LearnerWorld {
  requireRole(c, "student");
  const portfolio = L.myPortfolio(c);
  const facts = L.loadFacts(c, portfolio);
  const store = c.app.store;
  const decisions = store
    .list<DecisionDoc>(
      C.decision,
      (d) => d.portfolioId === portfolio.id && d.status !== "corrected",
    )
    .map((x) => x.doc)
    .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt));
  const receipts = store
    .list<any>("bff.receipts", (x) => x.portfolioId === portfolio.id)
    .map((x) => ({
      id: x.doc.id,
      versionNo: x.doc.versionNo,
      takenAt: x.doc.takenAt,
      itemCount: x.doc.itemCount,
    }));
  const tasks = store
    .list<L.TaskDoc>(
      C2.tasks,
      (t) => t.kind === "practical" && !t.retired && portfolio.unitIds.includes(t.unitId),
    )
    .map((x) => x.doc);
  const taskStatus = new Map(
    store
      .list<L.ProgressDoc>(C2.taskProgress, (x) => x.portfolioId === portfolio.id)
      .map((x) => [x.doc.taskId, x.doc.status] as const),
  );
  const nowIso = clock(c).toISOString();
  return {
    c,
    portfolio,
    facts,
    units: L.unitProgress(facts),
    decisions,
    receipts,
    tasks,
    taskStatus,
    today: isoDay(nowIso),
    nowIso,
  };
}

const firstName = (name: string | null): string | null =>
  name ? name.split(" ")[0] || null : null;

/** One chronological list of everything that happened in the learner's portfolio, newest first. */
export function buildEvents(w: LearnerWorld): LearnerEvent[] {
  const { c, facts, portfolio } = w;
  const out: LearnerEvent[] = [];
  const push = (e: Omit<LearnerEvent, "day">) => out.push({ ...e, day: isoDay(e.at) });
  const evidenceTitle = (id?: string) => facts.evidence.find((e) => e.id === id)?.title ?? null;

  for (const e of facts.evidence as EvidenceDoc[]) {
    const at = e.submittedAt ?? e.collectedAt;
    if (!at) continue;
    push({
      id: `ev:${e.id}`,
      at,
      kind: "evidence_added",
      params: {
        evidenceId: e.id,
        title: e.title,
        kind: L.KIND(e.mime),
        status: L.VIEW[e.status] ?? "draft",
        criteria: e.criterionIds?.length ?? 0,
      },
      route: `/portfolio/${e.id}`,
    });
    if (e.status === "withdrawn") {
      push({
        id: `wd:${e.id}`,
        at,
        kind: "evidence_withdrawn",
        params: { evidenceId: e.id, title: e.title },
        route: `/portfolio/${e.id}`,
      });
    }
  }

  for (const f of facts.feedback as FeedbackDoc[]) {
    const from = firstName(L.nameOf(c, f.from));
    push({
      id: `fb:${f.id}`,
      at: f.givenAt,
      kind: "feedback_given",
      params: {
        feedbackId: f.id,
        from,
        about: evidenceTitle(f.evidenceId),
        returned: facts.evidence.some((e) => e.id === f.evidenceId && e.status === "returned"),
      },
      route: `/feedback#${f.id}`,
    });
    if (f.acknowledgedAt) {
      push({
        id: `ack:${f.id}`,
        at: f.acknowledgedAt,
        kind: "feedback_acknowledged",
        params: { feedbackId: f.id, from, replied: !!f.learnerReply },
        route: `/feedback#${f.id}`,
      });
    }
  }

  for (const d of w.decisions) {
    const crit = facts.criteria.find((k) => k.id === d.criterionId);
    push({
      id: `dec:${d.id}`,
      at: d.decidedAt,
      kind: "decision_recorded",
      params: {
        decisionId: d.id,
        outcome: d.outcome,
        criterion: crit ? (crit.code ?? crit.id) : null,
        by: firstName(L.nameOf(c, d.decidedBy)),
      },
      route: "/results",
    });
  }

  for (const s of portfolio.stateHistory ?? []) {
    push({
      id: `st:${s.at}:${s.to}`,
      at: s.at,
      kind: "portfolio_state",
      params: { from: s.from, to: s.to },
      route: null,
    });
  }
  for (const r of w.receipts) {
    push({
      id: `rc:${r.id}`,
      at: r.takenAt,
      kind: "receipt_issued",
      params: { versionNo: r.versionNo, items: r.itemCount },
      route: "/portfolio/submit",
    });
  }
  return out.sort((a, b) => b.at.localeCompare(a.at));
}

/** Days on which the learner did something themselves (added evidence or read feedback). Staff actions do not keep a streak alive. */
export function learnerActiveDays(events: LearnerEvent[]): string[] {
  const mine: EventKind[] = ["evidence_added", "feedback_acknowledged", "evidence_withdrawn"];
  return [...new Set(events.filter((e) => mine.includes(e.kind)).map((e) => e.day))];
}

/** Evidence added per day, for the activity grid. */
export function evidenceCountsByDay(events: LearnerEvent[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of events) {
    if (e.kind !== "evidence_added") continue;
    out[e.day] = (out[e.day] ?? 0) + 1;
  }
  return out;
}

/** Monday-based week key of today minus `n` weeks. */
export function weekKeyAgo(today: string, n: number): string {
  return addDays(today, -7 * n);
}
