import { defineService, forbidden, needRt, notFound } from "../../core/service";
import { C } from "../../runtime/collections";
import type { DecisionDoc, PortfolioDoc, ReviewDoc } from "../../runtime/domain";
/** Builds the assessment-and-verification part of an authorised export: decisions (with revision history), reviews, verification samples and corrective actions for ONE portfolio, then applies the template's redactions (assessor names, internal comments, learner contact). Only registrars, verifiers, QA and admins — and the learner for their own, minus internal comments. */
export default defineService<
  {
    portfolioId: string;
    redact?: Array<"assessor_names" | "internal_comments" | "learner_contact">;
  },
  {
    portfolioId: string;
    decisions: unknown[];
    reviews: unknown[];
    verification: unknown[];
    correctiveActions: unknown[];
    redacted: string[];
    counts: Record<string, number>;
  }
>(
  {
    code: "POE-STO-011",
    name: "Include relevant assessment and verification records in authorised exports",
    roles: [
      "registrar",
      "internal_verifier",
      "external_verifier",
      "qa_officer",
      "institution_admin",
      "system_admin",
      "student",
    ],
  },
  (i, ctx) => {
    const rt = needRt(ctx);
    const p = rt.store.get<PortfolioDoc>(C.portfolio, i.portfolioId);
    if (!p) throw notFound("portfolio not found");
    const isOwner = p.learnerId === ctx.actor.id;
    const staff = ctx.actor.roles.some((r) => r !== "student");
    if (!isOwner && !staff) throw forbidden("not your portfolio");
    const red = new Set(i.redact ?? []);
    if (isOwner && !staff) {
      red.add("internal_comments");
    }
    const names = (id?: string | null) =>
      red.has("assessor_names") ? (id ? `assessor-${id.slice(-4)}` : null) : (id ?? null);
    const decisions = rt.store
      .list<DecisionDoc>(C.decision, (d) => d.portfolioId === p.id)
      .map((x) => x.doc)
      .sort((a, b) => a.decidedAt.localeCompare(b.decidedAt))
      .map((d) => ({
        id: d.id,
        criterionId: d.criterionId,
        unitId: d.unitId,
        outcome: d.outcome,
        decidedBy: names(d.decidedBy),
        decidedAt: d.decidedAt,
        rationale: red.has("internal_comments") ? undefined : d.rationale,
        revision: d.revision,
        supersedes: d.supersedes,
        status: d.status,
        hash: d.hash,
        prevHash: d.prevHash,
      }));
    const reviews = rt.store
      .list<ReviewDoc>(C.review, (r) => r.portfolioId === p.id)
      .map((x) => ({
        id: x.doc.id,
        assessorId: names(x.doc.assessorId),
        assignedAt: x.doc.assignedAt,
        dueAt: x.doc.dueAt,
        status: x.doc.status,
        completedAt: x.doc.completedAt,
      }));
    const dids = new Set(decisions.map((d) => d.id));
    const verification = rt.store
      .list<any>("poe.sample", (s) => dids.has(s.decisionId))
      .map((x) => ({
        id: x.id,
        decisionId: x.doc.decisionId,
        verifierId: names(x.doc.verifierId),
        status: x.doc.status,
        outcome: x.doc.outcome,
        comment: red.has("internal_comments") ? undefined : x.doc.comment,
      }));
    const ca = rt.store
      .list<any>(C.correctiveAction, (a) => a.portfolioId === p.id)
      .map((x) => ({
        id: x.id,
        title: x.doc.title,
        status: x.doc.status,
        severity: x.doc.severity,
      }));
    return {
      portfolioId: p.id,
      decisions,
      reviews,
      verification,
      correctiveActions: ca,
      redacted: [...red],
      counts: {
        decisions: decisions.length,
        reviews: reviews.length,
        verification: verification.length,
        correctiveActions: ca.length,
      },
    };
  },
);
