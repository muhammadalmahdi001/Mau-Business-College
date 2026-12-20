import { forbidden } from "../../core/service";
import { C, C2 } from "../../runtime/collections";
import type {
  DecisionDoc,
  EvidenceDoc,
  PersonDoc,
  PortfolioDoc,
  ReviewDoc,
} from "../../runtime/domain";
import { DAY_MS } from "../../runtime/domain";
import { isoDay, startOfDayMs } from "../dash-kit";
import * as L from "../learner";

/* ------------------------------------------------------------------------------------------------
 * One read of everything a learner's dashboards need. Every F4-A screen builds on this snapshot, so
 * the numbers on the dashboard, the calendar, the results page and the achievements page can never
 * disagree: they are all derived from the same facts, with the same rules.
 * ---------------------------------------------------------------------------------------------- */

export interface TaskDoc {
  id: string;
  title: string;
  unitId: string;
  kind: "practical" | "knowledge";
  dueOn?: string;
  retired?: boolean;
}
export interface TaskProgressDoc {
  id: string;
  portfolioId: string;
  taskId: string;
  status: string;
}
export interface ReceiptDoc {
  id: string;
  portfolioId: string;
  versionNo: number;
  takenAt: string;
  itemCount: number;
}
export interface GoalDoc {
  perWeek: number;
  setAt: string;
  /** Earlier goals, so past weeks are judged against the goal that was in force then. */
  history: Array<{ perWeek: number; from: string }>;
}
export const GOALS = "bff.goals";

export interface CriterionRow {
  id: string;
  unitId: string;
  code: string;
  text: string;
  required: boolean;
  state: L.CriterionState;
  evidence: EvidenceDoc[];
}
export interface UnitRow {
  id: string;
  code: string;
  title: string;
  criteria: CriterionRow[];
  total: number;
  covered: number;
  waiting: number;
  missing: number;
  pct: number;
}

export interface Snapshot {
  c: L.Ctx;
  p: PortfolioDoc;
  f: L.Facts;
  now: Date;
  today: string;
  units: UnitRow[];
  decisions: DecisionDoc[];
  reviews: ReviewDoc[];
  tasks: TaskDoc[];
  taskProgress: Map<string, TaskProgressDoc>;
  receipts: ReceiptDoc[];
  declarationAt: string | null;
  goal: GoalDoc | null;
}

/** Only learners have these screens. Staff who also hold the student role are still served as learners. */
export function requireLearner(c: L.Ctx): void {
  if (!c.actor.roles.includes("student")) throw forbidden("these screens are for learners");
}

/** When an item first counted: the recorded acceptance time when there is one, else the time it was handed in. */
export const acceptedAtOf = (e: EvidenceDoc): string =>
  (e as any).acceptedAt ?? e.submittedAt ?? e.collectedAt;
/** The moment a piece of evidence entered the portfolio. Drafts that were never handed in use their collection date. */
export const addedAtOf = (e: EvidenceDoc): string => e.submittedAt ?? e.collectedAt;

export function takeSnapshot(c: L.Ctx): Snapshot {
  requireLearner(c);
  const p = L.myPortfolio(c);
  const f = L.loadFacts(c, p);
  const by = L.evidenceByCriterion(f);
  const now = c.app.rt.clock();
  const units: UnitRow[] = f.units.map((u) => {
    const criteria: CriterionRow[] = f.criteria
      .filter((k) => k.unitId === u.id)
      .map((k) => ({
        id: k.id,
        unitId: k.unitId,
        code: k.code ?? k.id,
        text: k.text,
        required: k.mandatory !== false,
        state: L.criterionState(by.get(k.id)),
        evidence: (by.get(k.id) ?? []).filter((e) => L.LIVE.has(e.status)),
      }));
    const covered = criteria.filter((k) => k.state === "covered").length;
    const waiting = criteria.filter((k) => k.state === "waiting").length;
    return {
      id: u.id,
      code: u.code ?? u.id,
      title: u.title,
      criteria,
      total: criteria.length,
      covered,
      waiting,
      missing: criteria.length - covered - waiting,
      pct: criteria.length ? Math.round((covered / criteria.length) * 100) : 0,
    };
  });
  const store = c.app.store;
  const tasks = store
    .list<TaskDoc>(C2.tasks, (t) => !t.retired && p.unitIds.includes(t.unitId))
    .map((x) => x.doc);
  const taskProgress = new Map(
    store
      .list<TaskProgressDoc>(C2.taskProgress, (x) => x.portfolioId === p.id)
      .map((x) => [x.doc.taskId, x.doc] as const),
  );
  const decl = store.get<{ signedAt: string; signedBy: string }>("poe.declaration", p.id);
  return {
    c,
    p,
    f,
    now,
    today: isoDay(now),
    units,
    decisions: store
      .list<DecisionDoc>(C.decision, (d) => d.portfolioId === p.id)
      .map((x) => x.doc)
      .sort((a, b) => b.decidedAt.localeCompare(a.decidedAt)),
    reviews: store.list<ReviewDoc>(C.review, (r) => r.portfolioId === p.id).map((x) => x.doc),
    tasks,
    taskProgress,
    receipts: store
      .list<ReceiptDoc>("bff.receipts", (r) => r.portfolioId === p.id)
      .map((x) => x.doc)
      .sort((a, b) => a.versionNo - b.versionNo),
    declarationAt: decl && decl.signedBy === p.learnerId ? decl.signedAt : null,
    goal: store.get<GoalDoc>(GOALS, c.actor.id),
  };
}

/* ------------------------------------------------------------------ derived facts shared by several screens */

export const allCriteria = (s: Snapshot): CriterionRow[] => s.units.flatMap((u) => u.criteria);

export function totals(s: Snapshot) {
  const all = allCriteria(s);
  const covered = all.filter((k) => k.state === "covered").length;
  const waiting = all.filter((k) => k.state === "waiting").length;
  return {
    criteria: all.length,
    covered,
    waiting,
    missing: all.length - covered - waiting,
    pct: all.length ? Math.round((covered / all.length) * 100) : 0,
  };
}

/** How many criteria were covered at a given moment, judged from when accepted evidence first arrived. */
export function coveredAt(s: Snapshot, whenMs: number): number {
  const by = L.evidenceByCriterion(s.f);
  let n = 0;
  for (const k of s.f.criteria) {
    const hit = (by.get(k.id) ?? []).some(
      (e) => e.status === "accepted" && Date.parse(acceptedAtOf(e)) <= whenMs,
    );
    if (hit) n++;
  }
  return n;
}

export const coveragePctAt = (s: Snapshot, whenMs: number): number => {
  const total = s.f.criteria.length;
  return total ? Math.round((coveredAt(s, whenMs) / total) * 100) : 0;
};

/** Days on which the learner did something: added evidence, read feedback, or signed the declaration. */
export function activeDays(s: Snapshot): Set<string> {
  const days = new Set<string>();
  for (const e of s.f.evidence) {
    if (["draft"].includes(e.status)) continue;
    days.add(isoDay(addedAtOf(e)));
  }
  for (const fb of s.f.feedback) if (fb.acknowledgedAt) days.add(isoDay(fb.acknowledgedAt));
  if (s.declarationAt) days.add(isoDay(s.declarationAt));
  return days;
}

/** Timestamps of evidence the learner handed in (withdrawn and replaced items do not count towards goals). */
export function handedInTimes(s: Snapshot): string[] {
  return s.f.evidence
    .filter((e) => !["draft", "withdrawn", "superseded"].includes(e.status))
    .map(addedAtOf);
}

/** The straight-line share of the programme that should be covered by now, when the portfolio has a due date. */
export function plannedPctNow(s: Snapshot): number | null {
  if (!s.p.dueAt) return null;
  const start = Date.parse(s.p.createdAt);
  const end = Date.parse(s.p.dueAt);
  if (!(end > start)) return null;
  return Math.max(0, Math.min(100, Math.round(((s.now.getTime() - start) / (end - start)) * 100)));
}

export const daysLeft = (s: Snapshot, iso: string): number =>
  Math.round((startOfDayMs(iso) - startOfDayMs(s.now)) / DAY_MS);

export const personName = (s: Snapshot, id?: string | null): string | null => {
  if (!id) return null;
  return L.nameOf(s.c, id) ?? s.c.app.store.get<PersonDoc>(C.person, id)?.name ?? null;
};

export const firstName = (n: string | null): string | null => (n ?? "").split(" ")[0] || null;

/** The newest decision for each criterion; a corrected decision is superseded by the one that replaced it. */
export function currentDecisionByCriterion(s: Snapshot): Map<string, DecisionDoc> {
  const m = new Map<string, DecisionDoc>();
  for (const d of s.decisions) {
    if (!d.criterionId || d.status === "corrected") continue;
    const prev = m.get(d.criterionId);
    if (
      !prev ||
      d.revision > prev.revision ||
      (d.revision === prev.revision && d.decidedAt > prev.decidedAt)
    )
      m.set(d.criterionId, d);
  }
  return m;
}

export const isCompetent = (outcome: string): boolean => outcome === "competent";
