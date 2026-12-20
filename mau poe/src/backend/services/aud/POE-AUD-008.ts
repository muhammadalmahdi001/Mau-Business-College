import { conflict, defineService, ensure, forbidden, needRt, notFound } from "../../core/service";
import { GENESIS, linkHash, type ChainLink } from "../../core/chain";
import { C } from "../../runtime/collections";
import type { DecisionDoc, PortfolioDoc } from "../../runtime/domain";
type In =
  | {
      op: "record";
      portfolioId: string;
      criterionId?: string;
      unitId?: string;
      outcome: string;
      rationale: string;
      evidenceIds?: string[];
    }
  | { op: "correct"; decisionId: string; outcome: string; rationale: string; reason: string }
  | { op: "history"; portfolioId: string; criterionId?: string; unitId?: string };
/**
 * Assessment decisions as an append-only, hash-linked record per portfolio. `record` is allowed only for the ASSIGNED assessor, while the portfolio is
 * under review, never for someone who trained the learner, and not twice for the same criterion/unit (use `correct`). `correct` adds a new
 * revision that points at the one it supersedes and states the reason; the earlier decision is never edited. Each link's hash covers its content
 * and the previous link, so changing any past decision breaks every later hash.
 */
/** Outcomes a decision may take: the institution's verified vocabulary when one is configured (admin.config / outcome-vocabulary), otherwise the two base outcomes. A decision outside the scheme is refused rather than stored. */
function allowedOutcomes(rt: any): string[] {
  const v = rt.store.get("admin.config", "outcome-vocabulary") as
    | { verified?: boolean; outcomes?: Array<{ value: string }> }
    | undefined;
  return v?.verified && v.outcomes?.length
    ? v.outcomes.map((o) => o.value)
    : ["competent", "not_yet_competent"];
}
export default defineService<In, any>(
  {
    code: "POE-AUD-008",
    name: "Record assessment decisions and revisions",
    roles: [
      "internal_assessor",
      "rpl_assessor",
      "external_assessor",
      "internal_verifier",
      "qa_officer",
      "registrar",
      "student",
      "programme_coordinator",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const now = ctx.now().toISOString();
    const chainOf = (pid: string): Array<ChainLink<Omit<DecisionDoc, "hash" | "prevHash">>> =>
      rt.store
        .list<DecisionDoc>(C.decision, (d) => d.portfolioId === pid)
        .map((x) => x.doc)
        .sort((a, b) => a.decidedAt.localeCompare(b.decidedAt) || a.id.localeCompare(b.id))
        .map((d, k) => ({
          seq: k + 1,
          at: d.decidedAt,
          prevHash: d.prevHash,
          hash: d.hash,
          payload: d,
        }));
    const same = (d: DecisionDoc, c?: string, u?: string) =>
      (c ? d.criterionId === c : !d.criterionId) && (u ? d.unitId === u : !d.unitId);
    if (i.op === "history") {
      const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
      if (!p) throw notFound("portfolio not found");
      const staff = ctx.actor.roles.some((r) => r !== "student");
      if (!staff && p.learnerId !== ctx.actor.id) throw forbidden("not your portfolio");
      const hist = chainOf(p.id)
        .map((l) => l.payload as DecisionDoc)
        .filter((d) => (!i.criterionId && !i.unitId) || same(d, i.criterionId, i.unitId));
      return { decisions: hist.map((d) => (staff ? d : { ...d, rationale: d.rationale })) };
    }
    const isAssessor = ctx.actor.roles.some((r) =>
      ["internal_assessor", "rpl_assessor", "external_assessor"].includes(r),
    );
    const isReviewer = ctx.actor.roles.some((r) => ["internal_verifier", "qa_officer"].includes(r));
    ensure(isAssessor || (i.op === "correct" && isReviewer), "only assessors record decisions");
    if (i.op === "record") {
      const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
      if (!p) throw notFound("portfolio not found");
      if (p.state !== "under_review")
        throw conflict(`portfolio is ${p.state}; decisions are recorded while it is under review`);
      if (p.assessorId !== ctx.actor.id)
        throw forbidden("you are not the assigned assessor for this portfolio");
      if (p.trainerId === ctx.actor.id)
        throw forbidden("you trained this learner and cannot assess them");
      if (p.learnerId === ctx.actor.id) throw forbidden("you cannot assess yourself");
      ensure(!!i.criterionId || !!i.unitId, "a decision needs a criterion or a unit");
      ensure(i.rationale.trim().length >= 10, "write a rationale of at least 10 characters");
      ensure(!!i.outcome.trim(), "outcome is required");
      ensure(
        allowedOutcomes(rt).includes(i.outcome.trim()),
        `outcome '${i.outcome.trim()}' is not in the assessment scheme (${allowedOutcomes(rt).join(", ")})`,
      );
      const existing = chainOf(p.id)
        .map((l) => l.payload as DecisionDoc)
        .find((d) => same(d, i.criterionId, i.unitId) && d.status !== "corrected");
      if (existing)
        throw conflict(`a decision already exists (${existing.id}); record a correction instead`);
      if (i.evidenceIds?.length)
        for (const id of i.evidenceIds) {
          const e = rt.store.get<{ portfolioId: string; status: string }>(C.evidence, id);
          ensure(!!e && e.portfolioId === p.id, `evidence ${id} is not in this portfolio`);
          ensure(
            e!.status !== "rejected",
            `evidence ${id} was rejected and cannot support a decision`,
          );
        }
      return write(p.id, {
        id: "",
        portfolioId: p.id,
        criterionId: i.criterionId,
        unitId: i.unitId,
        outcome: i.outcome.trim(),
        decidedBy: ctx.actor.id,
        decidedAt: now,
        rationale: i.rationale.trim(),
        revision: 1,
        status: "final",
        evidenceIds: i.evidenceIds,
      } as never);
    }
    const old = rt.store.get<DecisionDoc>(C.decision, i.decisionId);
    if (!old) throw notFound("decision not found");
    if (old.status === "corrected") throw conflict("this decision has already been superseded");
    ensure(i.reason.trim().length >= 10, "state why the decision is being corrected");
    ensure(i.rationale.trim().length >= 10, "write the new rationale");
    ensure(
      allowedOutcomes(rt).includes(i.outcome.trim()),
      `outcome '${i.outcome.trim()}' is not in the assessment scheme (${allowedOutcomes(rt).join(", ")})`,
    );
    const p = rt.store.get<PortfolioDoc>(C.portfolio, old.portfolioId)!;
    if (["verified", "archived"].includes(p.state)) {
      if (!isReviewer)
        throw forbidden(
          "a verified decision can only be revised by an independent verifier or QA, with the reason recorded",
        );
      if (old.decidedBy === ctx.actor.id)
        throw forbidden(
          "a verified decision must be revised by someone other than the person who made it",
        );
    } else if (p.state !== "under_review")
      throw conflict(
        `portfolio is ${p.state}; decisions are corrected while it is under review, or after verification by an independent verifier`,
      );
    if (
      old.decidedBy !== ctx.actor.id &&
      !ctx.actor.roles.some((r) => ["qa_officer", "internal_verifier"].includes(r))
    )
      throw forbidden("only the original assessor, a verifier or QA can correct a decision");
    if (p.learnerId === ctx.actor.id)
      throw forbidden("you cannot correct decisions about yourself");
    const rev: any = {
      ...old,
      id: "",
      outcome: i.outcome.trim(),
      rationale: i.rationale.trim(),
      decidedBy: ctx.actor.id,
      decidedAt: now,
      revision: old.revision + 1,
      supersedes: old.id,
      status: "final",
      correctionReason: i.reason.trim(),
    };
    return write(old.portfolioId, rev, old);
    function write(pid: string, d: DecisionDoc, superseded?: DecisionDoc) {
      return rt.store.transaction(() => {
        const links = chainOf(pid);
        const last = links[links.length - 1];
        const id = `D-${String(rt.store.nextSeq("decision.seq")).padStart(7, "0")}`;
        const prevHash = last?.hash ?? GENESIS;
        const { hash: _h, prevHash: _p, ...content } = { ...d, id } as DecisionDoc;
        const { status: _s, ...hashed } =
          content as DecisionDoc; /* status is excluded from the hash: a superseded decision flips to 'corrected' without invalidating its link */
        const doc: DecisionDoc = {
          ...content,
          prevHash,
          hash: linkHash(links.length + 1, d.decidedAt, prevHash, hashed),
        };
        rt.store.put(C.decision, id, doc);
        if (superseded)
          rt.store.put(C.decision, superseded.id, { ...superseded, status: "corrected" });
        rt.audit({
          actor: ctx.actor.id,
          action: superseded ? "decision.corrected" : "decision.recorded",
          entity: "decision",
          entityId: id,
          data: {
            portfolioId: pid,
            outcome: d.outcome,
            revision: d.revision,
            supersedes: superseded?.id,
          },
        });
        rt.bus.publish(
          "decision.recorded",
          {
            decisionId: id,
            portfolioId: pid,
            learnerId: rt.store.get<PortfolioDoc>(C.portfolio, pid)?.learnerId,
            outcome: d.outcome,
            revision: d.revision,
          },
          { actor: ctx.actor.id, entity: { kind: "decision", id } },
        );
        return { decision: doc };
      });
    }
  },
);
