import { C } from "../../runtime/collections";
import type { DecisionDoc } from "../../runtime/domain";
import { pct, type Ctx } from "../dash-kit";
import * as L from "../learner";
import { loadWorld } from "./events";

/* ------------------------------------------------------------------------------------------------
 * Results transcript: for each unit and criterion, the latest decision and the history behind it.
 * Results are provisional until the portfolio is verified; the model says so and the client shows it.
 * ---------------------------------------------------------------------------------------------- */

export type CriterionResult = "competent" | "not_yet_competent" | "not_assessed";

const normalise = (outcome: string): CriterionResult =>
  outcome === "competent"
    ? "competent"
    : outcome === "not_yet_competent"
      ? "not_yet_competent"
      : "not_assessed";

export function results(c: Ctx) {
  const w = loadWorld(c);
  const all = c.app.store
    .list<DecisionDoc>(C.decision, (d) => d.portfolioId === w.portfolio.id)
    .map((x) => x.doc)
    .sort((a, b) => a.revision - b.revision || a.decidedAt.localeCompare(b.decidedAt));
  const official = w.portfolio.state === "verified";

  const byCriterion = new Map<string, DecisionDoc[]>();
  for (const d of all) {
    if (!d.criterionId) continue;
    byCriterion.set(d.criterionId, [...(byCriterion.get(d.criterionId) ?? []), d]);
  }

  const units = w.units.map((u) => {
    const criteria = u.criteria.map((k) => {
      const chain = byCriterion.get(k.id) ?? [];
      const latest = [...chain].reverse().find((d) => d.status !== "corrected") ?? null;
      return {
        id: k.id,
        code: k.code,
        text: k.text,
        required: k.required,
        evidenceState: k.status,
        result: latest ? normalise(latest.outcome) : ("not_assessed" as CriterionResult),
        decidedAt: latest?.decidedAt ?? null,
        decidedBy: latest ? L.nameOf(c, latest.decidedBy) : null,
        rationale: latest?.rationale ?? null,
        revisions: chain.length,
        corrected: chain.some((d) => d.status === "corrected"),
        history: chain.map((d) => ({
          id: d.id,
          revision: d.revision,
          outcome: normalise(d.outcome),
          status: d.status,
          at: d.decidedAt,
          by: L.nameOf(c, d.decidedBy),
          rationale: d.rationale ?? null,
          supersedes: d.supersedes ?? null,
        })),
      };
    });
    const competent = criteria.filter((k) => k.result === "competent").length;
    const notYet = criteria.filter((k) => k.result === "not_yet_competent").length;
    const assessed = competent + notYet;
    const requiredAll = criteria.filter((k) => k.required);
    const unitResult: "competent" | "not_yet_competent" | "in_progress" | "not_assessed" =
      requiredAll.length > 0 && requiredAll.every((k) => k.result === "competent")
        ? "competent"
        : notYet > 0
          ? "not_yet_competent"
          : assessed > 0
            ? "in_progress"
            : "not_assessed";
    return {
      id: u.id,
      code: u.code,
      title: u.title,
      result: unitResult,
      counts: {
        total: criteria.length,
        competent,
        notYet,
        notAssessed: criteria.length - assessed,
      },
      pctAssessed: pct(assessed, criteria.length),
      criteria,
    };
  });

  const totals = units.reduce(
    (a, u) => ({
      criteria: a.criteria + u.counts.total,
      competent: a.competent + u.counts.competent,
      notYet: a.notYet + u.counts.notYet,
      notAssessed: a.notAssessed + u.counts.notAssessed,
    }),
    { criteria: 0, competent: 0, notYet: 0, notAssessed: 0 },
  );
  const unitsCompetent = units.filter((u) => u.result === "competent").length;

  return {
    portfolio: { id: w.portfolio.id, state: w.portfolio.state },
    official,
    provisional: !official,
    totals,
    units,
    summary: {
      unitsTotal: units.length,
      unitsCompetent,
      overall:
        units.length > 0 && unitsCompetent === units.length
          ? "competent"
          : totals.notYet > 0
            ? "some_not_yet"
            : totals.competent > 0
              ? "in_progress"
              : "not_assessed",
      lastDecisionAt: all.length ? all[all.length - 1].decidedAt : null,
    },
    /** Criteria the learner may ask about; the appeal screen decides eligibility. */
    canAppeal: totals.notYet > 0,
  };
}

/** Rows for the learner's own CSV download. The client builds the file; the server only supplies the rows in one stable order. */
export function resultRows(c: Ctx) {
  const r = results(c);
  return r.units.flatMap((u) =>
    u.criteria.map((k) => ({
      unitCode: u.code,
      unitTitle: u.title,
      criterionCode: k.code,
      criterion: k.text,
      result: k.result,
      decidedOn: k.decidedAt ? k.decidedAt.slice(0, 10) : "",
      decidedBy: k.decidedBy ?? "",
    })),
  );
}
