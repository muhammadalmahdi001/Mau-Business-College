import { forbidden } from "../../core/service";
import { C } from "../../runtime/collections";
import type {
  CorrectiveActionDoc,
  DecisionDoc,
  PortfolioDoc,
  StaffDoc,
} from "../../runtime/domain";
import { VC, isVerifier, type FindingDoc, type PlanDoc, type VerdictDoc } from "../verify";
import {
  clock,
  countByWeek,
  docs,
  groupBy,
  isoDay,
  lastWeeks,
  pct,
  round1,
  sum,
  type Ctx,
} from "../dash-kit";

/* ------------------------------------------------------------------------------------------------
 * Verifier dashboards: how the sample was drawn, what was found, and how consistent assessors are.
 * Consistency is shown as a ratio next to the group average so one assessor is never singled out by a
 * raw count. A verifier sees patterns; the finding itself is recorded in the sampling screens.
 * ---------------------------------------------------------------------------------------------- */

export function requireVerifier(c: Ctx): void {
  if (!isVerifier(c.actor)) throw forbidden("this screen is for verifiers");
}

export function verifierDashboard(c: Ctx) {
  requireVerifier(c);
  const today = isoDay(clock(c));
  const nowMs = clock(c).getTime();
  const plan = c.app.store.get<PlanDoc>(VC.plan, "current") ?? null;
  const findings = docs<FindingDoc>(c.app, VC.finding);
  const verdicts = docs<VerdictDoc>(c.app, VC.verdict);
  const actions = docs<CorrectiveActionDoc>(c.app, C.correctiveAction, (a) => !!a.findingId);
  const weeks = lastWeeks(today, 8);
  const found = countByWeek(
    findings.map((f) => f.at),
    weeks,
  );
  const verdictByWeek = countByWeek(
    verdicts.map((v) => v.at),
    weeks,
  );
  const bySeverity = groupBy(findings, (f) => f.severity);
  const byCategory = groupBy(findings, (f) => f.category);
  const open = actions.filter((a) => a.status === "open");
  const overdue = open.filter((a) => Date.parse(a.dueAt) < nowMs);
  const closed = actions.filter((a) => a.status === "done" && (a.closedAt ?? a.doneAt));
  const closeDays = closed.map(
    (a) => (Date.parse((a.closedAt ?? a.doneAt)!) - Date.parse(a.raisedAt)) / 86_400_000,
  );
  const approved = verdicts.filter((v) => v.outcome === "approve").length;
  return {
    updatedAt: clock(c).toISOString(),
    sample: plan
      ? {
          drawnOn: plan.at.slice(0, 10),
          seed: plan.seed,
          selected: plan.selected.length,
          checked: new Set(verdicts.filter((v) => v.planId === plan.id).map((v) => v.portfolioId))
            .size,
          standardPct: plan.standardPct,
          newAssessorPct: plan.newAssessorPct,
        }
      : null,
    findings: {
      total: findings.length,
      open: findings.filter((f) => f.status === "open").length,
      critical: (bySeverity.critical ?? []).length,
      major: (bySeverity.major ?? []).length,
      minor: (bySeverity.minor ?? []).length,
      perWeek: weeks.map((w) => ({
        weekStart: w,
        findings: found[w] ?? 0,
        verdicts: verdictByWeek[w] ?? 0,
      })),
      byCategory: Object.entries(byCategory)
        .map(([category, list]) => ({ category, count: list.length }))
        .sort((a, b) => b.count - a.count),
    },
    verdicts: {
      total: verdicts.length,
      approved,
      returned: verdicts.length - approved,
      approvedPct: verdicts.length ? pct(approved, verdicts.length) : null,
    },
    actions: {
      open: open.length,
      overdue: overdue.length,
      closed: closed.length,
      meanDaysToClose: closeDays.length ? round1(sum(closeDays) / closeDays.length) : null,
      oldestOverdueDays: overdue.length
        ? Math.max(...overdue.map((a) => Math.floor((nowMs - Date.parse(a.dueAt)) / 86_400_000)))
        : null,
    },
    perAssessor:
      plan?.perAssessor.map((a) => ({
        assessorId: a.assessorId,
        population: a.population,
        selected: a.selected,
        forcedHighRisk: a.forcedHighRisk,
      })) ?? [],
  };
}

/** How consistent each assessor's decisions look: share of "not yet competent" against the group, and how often decisions are corrected. */
export function verifierConsistency(c: Ctx) {
  requireVerifier(c);
  const decisions = docs<DecisionDoc>(c.app, C.decision);
  const staff = docs<StaffDoc>(c.app, C.staff, (s) =>
    s.roles.some((r) => ["internal_assessor", "rpl_assessor"].includes(r)),
  );
  const findings = docs<FindingDoc>(c.app, VC.finding);
  const groupNotYet = decisions.length
    ? pct(decisions.filter((d) => d.outcome === "not_yet_competent").length, decisions.length)
    : 0;
  const rows = staff.map((s) => {
    const mine = decisions.filter((d) => d.decidedBy === s.id);
    const notYet = mine.filter((d) => d.outcome === "not_yet_competent").length;
    const corrected = mine.filter((d) => d.status === "corrected" || d.revision > 1).length;
    const rationale = mine.filter((d) => (d.rationale ?? "").trim().length >= 20).length;
    const mineFindings = findings.filter((f) => f.assessorId === s.id);
    return {
      assessorId: s.id,
      name: s.name,
      decisions: mine.length,
      notYetPct: mine.length ? pct(notYet, mine.length) : null,
      deviation: mine.length ? pct(notYet, mine.length) - groupNotYet : null,
      correctedPct: mine.length ? pct(corrected, mine.length) : null,
      rationalePct: mine.length ? pct(rationale, mine.length) : null,
      findings: mineFindings.length,
      openFindings: mineFindings.filter((f) => f.status === "open").length,
      portfolios: new Set(mine.map((d) => d.portfolioId)).size,
      enoughToCompare: mine.length >= 5,
    };
  });
  rows.sort((a, b) => b.findings - a.findings || b.decisions - a.decisions);
  const portfolios = docs<PortfolioDoc>(c.app, C.portfolio);
  return {
    groupNotYetPct: groupNotYet,
    assessors: rows,
    note: { minDecisions: 5, portfolios: portfolios.length },
  };
}
